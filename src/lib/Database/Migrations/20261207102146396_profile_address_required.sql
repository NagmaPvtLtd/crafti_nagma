-- Address line 2 and landmark are required by the profile form, so the table
-- stops storing NULL in them: a row written by any path - a sign-up, an
-- import, an admin tool - holds a value or '', never a NULL that every reader
-- has to coalesce.
--
-- Empty rows are resolved BEFORE the tightening, never by it. TiDB refuses a
-- NOT NULL alter over existing NULLs with WARN_DATA_TRUNCATED (1265); MySQL
-- answers 1138. Either way the runner stops, records nothing, and because
-- migrations run at boot every request retries this file - an abort here is an
-- outage, not a warning. So the NULLs are filled in explicitly and the ALTER
-- finds nothing left to convert.
--
-- DEFAULT '' is what a writer that omits the column gets; the Google sign-up
-- insert does exactly that. The form's required-text check is what makes an
-- address usable, and the flag at the end is what keeps an empty one from
-- looking complete.
UPDATE users
SET address_line_2 = ''
WHERE address_line_2 IS NULL;
UPDATE users
SET landmark = ''
WHERE landmark IS NULL;
ALTER TABLE users
MODIFY COLUMN address_line_2 VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE users
MODIFY COLUMN landmark VARCHAR(255) NOT NULL DEFAULT '';
UPDATE users
SET profile_completed = FALSE
WHERE profile_completed = TRUE
  AND (
    NULLIF(TRIM(address_line_2), '') IS NULL
    OR NULLIF(TRIM(landmark), '') IS NULL
    OR address_line_2 = '-'
    OR landmark = '-'
  );