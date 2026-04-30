// src/utils/GuardHandler.js
import { isImmune } from './Permissions.js';
import { applySanction } from './Sanction.js';
import { dispatchGuardLog } from './AuditLogger.js';
import { findAuditEntry } from './AuditCache.js';
import { shouldSanction } from './SanctionTracker.js';

/**
 * Factory for lightweight guard handlers. Keeps audit resolution, reversal,
 * sanctions and logging aligned across modules.
 *
 * Pipeline:
 *   1. Guard enabled / module toggle on?
 *   2. Resolve audit-log entry via cache (fewer REST calls).
 *   3. Immune executor? Bypass only when `allowImmune(ctx)` says so (e.g. vanity rules).
 *   4. `revert(ctx)` — undo or tear down resource; errors logged, flow continues.
 *   5. `trackAction` — ledger bookkeeping (rate thresholds).
 *   6. `shouldSanction` dedupe gate, then `applySanction`.
 *   7. `dispatchGuardLog` persists the row asynchronously.
 *
 * @template TArgs
 * @param {{
 *   name: string,
 *   eventName: string,
 *   once?: boolean,
 *   module: keyof import('../structures/Database.js').GuildSettings['modules'],
 *   action: string,
 *   auditType: number,
 *   resolveGuild: (...args: TArgs[]) => import('discord.js').Guild | null | undefined,
 *   resolveTarget?: (...args: TArgs[]) => string | null | undefined,
 *   precheck?: (ctx: GuardCtx<TArgs>) => boolean | Promise<boolean>,
 *   matchEntry?: (entry: import('discord.js').GuildAuditLogsEntry, ctx: GuardCtx<TArgs>) => boolean,
 *   allowImmune?: (ctx: GuardCtx<TArgs>) => boolean,
 *   thresholdGate?: (ctx: GuardCtx<TArgs>) => boolean,
 *   revert: (ctx: GuardCtx<TArgs>) => Promise<{ reverted: boolean, details?: string|null }>,
 *   sanctionReason: string | ((ctx: GuardCtx<TArgs>) => string),
 *   targetIdForLog?: (ctx: GuardCtx<TArgs>) => string | null,
 *   detailsForLog?: (ctx: GuardCtx<TArgs>) => string | null,
 * }} spec
 */
export function createGuardHandler(spec) {
  return {
    name: spec.eventName,
    once: spec.once,

    /** @param {import('../structures/GuardClient.js').GuardClient} client @param {...any} args */
    async execute(client, ...args) {
      const guild = spec.resolveGuild(...args);
      if (!guild) return;

      const settings = client.getSettings(guild.id);
      if (!settings.guardEnabled) return;
      if (!settings.modules[spec.module]) return;

      /** @type {GuardCtx<any>} */
      const ctx = {
        client, guild, settings, args,
        executorId: '',
        executor: null,
        entry: null,
        targetId: spec.resolveTarget?.(...args) ?? null,
      };

      if (spec.precheck) {
        const ok = await spec.precheck(ctx);
        if (!ok) return;
      }

      const entry = await findAuditEntry(guild, spec.auditType, (e) => {
        if (spec.matchEntry) return spec.matchEntry(e, ctx);
        if (ctx.targetId) return e.target?.id === ctx.targetId;
        return true;
      });
      if (!entry) return;

      ctx.entry = entry;
      ctx.executor = entry.executor ?? null;
      ctx.executorId = entry.executorId ?? '';
      if (!ctx.executorId) return;

      const allowImmuneBypass = spec.allowImmune?.(ctx) ?? false;
      if (!allowImmuneBypass && isImmune(client, guild, ctx.executorId)) return;

      if (spec.thresholdGate) {
        const passes = spec.thresholdGate(ctx);
        if (!passes) return;
      }

      let revertResult = { reverted: false, details: /** @type {string|null|undefined} */ (null) };
      try {
        revertResult = await spec.revert(ctx);
      } catch (err) {
        client.log.warn(`[${spec.name}] revert threw`, err);
      }

      client.trackAction(guild.id, ctx.executorId, spec.action);

      let sanction = 'skipped';
      if (shouldSanction(guild.id, ctx.executorId)) {
        const reason = typeof spec.sanctionReason === 'function'
          ? spec.sanctionReason(ctx)
          : spec.sanctionReason;
        sanction = await applySanction(guild, ctx.executorId, settings.punishment, reason);
      }

      dispatchGuardLog(client, guild, {
        module: spec.module,
        action: spec.action,
        actorId: ctx.executorId,
        targetId: spec.targetIdForLog?.(ctx) ?? ctx.targetId ?? null,
        reverted: !!revertResult.reverted,
        sanction,
        details: spec.detailsForLog?.(ctx) ?? revertResult.details ?? null,
      });
    },
  };
}

/**
 * @template T
 * @typedef {{
 *  client: import('../structures/GuardClient.js').GuardClient,
 *  guild: import('discord.js').Guild,
 *  settings: import('../structures/Database.js').GuildSettings,
 *  args: T[],
 *  entry: ?import('discord.js').GuildAuditLogsEntry,
 *  executor: ?import('discord.js').User,
 *  executorId: string,
 *  targetId: ?string,
 * }} GuardCtx
 */
