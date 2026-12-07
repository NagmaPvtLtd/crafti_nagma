-- A session's age is now measured twice: from its last use (the idle
-- window, which restarts on every request) and from sign-in (the absolute
-- window, which never restarts). Until now the table only knew `created_at`,
-- so pruning treated a device someone used this morning exactly like one
-- left behind in March - a returning customer's other tab was signed out
-- for no reason of its own.
--
-- The column is added nullable so existing rows can be backfilled from
-- `created_at` (their honest starting point) before it is tightened to NOT
-- NULL; a new column cannot be NOT NULL with no value to give it.
ALTER TABLE user_sessions ADD COLUMN last_seen_at DATETIME NULL;

UPDATE user_sessions SET last_seen_at = created_at WHERE last_seen_at IS NULL;

ALTER TABLE user_sessions MODIFY COLUMN last_seen_at DATETIME NOT NULL;

-- The prune asks "this user's rows older than X"; the existing index is
-- (user_id, created_at) and cannot answer that for the idle window.
ALTER TABLE user_sessions ADD INDEX idx_user_sessions_user_last_seen (user_id, last_seen_at);
