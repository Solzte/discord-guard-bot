-- ============================================================================
-- Discord Guard Bot - MariaDB Schema (v2.0.0)
-- ============================================================================
-- Run with:  mysql -u root -p guardbot < schema.sql
-- (or use `npm run db:init`).
-- ----------------------------------------------------------------------------

CREATE DATABASE IF NOT EXISTS guardbot
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE guardbot;

-- ----------------------------------------------------------------------------
-- Per-guild configuration. Loaded into memory on startup (cache-first).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id           VARCHAR(32)  NOT NULL PRIMARY KEY,
  log_channel_id     VARCHAR(32)  DEFAULT NULL,
  guard_enabled      TINYINT(1)   NOT NULL DEFAULT 1,
  module_channels    TINYINT(1)   NOT NULL DEFAULT 1,
  module_roles       TINYINT(1)   NOT NULL DEFAULT 1,
  module_webhooks    TINYINT(1)   NOT NULL DEFAULT 1,
  module_vanity      TINYINT(1)   NOT NULL DEFAULT 1,
  module_bots        TINYINT(1)   NOT NULL DEFAULT 1,
  module_bans        TINYINT(1)   NOT NULL DEFAULT 1,
  punishment         ENUM('ban','kick','strip') NOT NULL DEFAULT 'ban',
  action_limit       SMALLINT     NOT NULL DEFAULT 4,
  action_window_ms   INT          NOT NULL DEFAULT 10000,
  protected_name     VARCHAR(128) DEFAULT NULL,
  protected_vanity   VARCHAR(64)  DEFAULT NULL,
  protected_icon_url TEXT         DEFAULT NULL,
  lockdown_active    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Tiered whitelist:
--   owner  -> full control, never sanctioned
--   admin  -> may modify guard settings; bypasses guard
--   bypass -> ignored by guard but cannot manage settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS whitelist (
  guild_id   VARCHAR(32)  NOT NULL,
  user_id    VARCHAR(32)  NOT NULL,
  tier       ENUM('owner','admin','bypass') NOT NULL DEFAULT 'bypass',
  added_by   VARCHAR(32)  NOT NULL,
  added_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (guild_id, user_id),
  KEY idx_whitelist_guild (guild_id)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Audit / interception log (append-only).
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
  KEY idx_logs_actor (actor_id)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Snapshot system (role + channel structure backups).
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
