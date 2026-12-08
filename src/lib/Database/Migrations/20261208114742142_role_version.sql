-- Token freshness stamp: bumped whenever users.role or users.status changes so a
-- stale JWT can no longer carry old authority until SESSION_MAX_AGE_SECONDS (6 months).
--
-- NOT NULL DEFAULT 0 backfills every existing row in one statement. A bump is
-- always `role_version = role_version + 1`, never a timestamp comparison, so
-- clock skew and two changes in the same second cannot look identical.
--
-- Sits directly after `status` because the two columns it stamps are `role`
-- and `status`; LATEST_SCHEMA.sql keeps the same position.
ALTER TABLE users
ADD COLUMN role_version INT UNSIGNED NOT NULL DEFAULT 0
AFTER status;