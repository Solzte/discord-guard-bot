-- ============================================================================
-- Discord Guard Bot - MariaDB schema (v3.0.0)
-- ============================================================================
-- Full local bootstrap: mysql -u root -p < schema.sql  (creates `guardbot` + tables)
-- `npm run db:init`: connects to DB_NAME from .env; skips CREATE DATABASE / USE lines for
-- Pterodactyl/shared hosting where you only receive one database name.
-- ----------------------------------------------------------------------------

CREATE DATABASE IF NOT EXISTS guardbot
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE guardbot;

-- ----------------------------------------------------------------------------
-- Per-guild configuration — hydrated into RAM on startup.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id           VARCHAR(32)  NOT NULL PRIMARY KEY,
  guard_enabled      TINYINT(1)   NOT NULL DEFAULT 1,
  module_channels    TINYINT(1)   NOT NULL DEFAULT 1,
  module_roles       TINYINT(1)   NOT NULL DEFAULT 1,
  module_webhooks    TINYINT(1)   NOT NULL DEFAULT 1,
  module_vanity      TINYINT(1)   NOT NULL DEFAULT 1,
  module_bots        TINYINT(1)   NOT NULL DEFAULT 1,
  module_bans        TINYINT(1)   NOT NULL DEFAULT 1,
  punishment         ENUM('ban','kick','strip') NOT NULL DEFAULT 'ban',
  action_limit       SMALLINT     NOT NULL DEFAULT 4,
  action_window_ms   INT          NOT NULL DEFAULT 60000,
  protected_name     VARCHAR(128) DEFAULT NULL,
  protected_vanity   VARCHAR(64)  DEFAULT NULL,
  protected_icon_url TEXT         DEFAULT NULL,
  created_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Optional: widen mass-ban window on existing DB rows (was 10s in older builds):
-- UPDATE guild_settings SET action_window_ms = 60000;

-- Older installs: optionally drop obsolete columns/tables --
-- ALTER TABLE guild_settings DROP COLUMN log_channel_id;
-- ALTER TABLE guild_settings DROP COLUMN lockdown_active;
-- DROP TABLE IF EXISTS whitelist;

-- ----------------------------------------------------------------------------
-- Audit / interception log (append-only, batched inserts at runtime).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guard_logs (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  guild_id   VARCHAR(32)  NOT NULL,
  module     VARCHAR(32)  NOT NULL,
  action     VARCHAR(64)  NOT NULL,
  actor_id   VARCHAR(32)  DEFAULT NULL,
  target_id  VARCHAR(32)  DEFAULT NULL,
  reverted   TINYINT(1)   NOT NULL DEFAULT 0,
  sanction   VARCHAR(32)  DEFAULT NULL,
  details    TEXT         DEFAULT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_logs_guild (guild_id, created_at),
  KEY idx_logs_actor (actor_id),
  KEY idx_logs_module_action (module, action)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Snapshot payloads (guild structure backups).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS snapshots (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  guild_id   VARCHAR(32)  NOT NULL,
  name       VARCHAR(64)  NOT NULL,
  payload    LONGTEXT     NOT NULL,
  created_by VARCHAR(32)  NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_snap_guild (guild_id, created_at)
) ENGINE=InnoDB;
