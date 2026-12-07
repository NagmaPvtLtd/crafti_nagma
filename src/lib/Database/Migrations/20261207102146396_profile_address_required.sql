-- Address line 2 and landmark are required by the profile form, so the table
-- enforces them too: a row written anywhere else (a future import, an admin
-- tool, a sign-up flow) can no longer be incomplete and render half an address.
--
-- The two parts are split on purpose. Tightening runs alone: it aborts when
-- real rows still have nothing stored (NULL) and would be silently rewritten
-- as '', instead of riding along with the fix-up. Existing rows are then
-- backfilled from what they already carry, and an empty 'landmark' never makes
-- a profile look complete.
ALTER TABLE users
MODIFY COLUMN address_line_2 VARCHAR(255) NOT NULL,
MODIFY COLUMN landmark VARCHAR(255) NOT NULL;

UPDATE users
SET address_line_2 = '-', landmark = '-'
WHERE address_line_2 = '' OR landmark = '';

UPDATE users
SET profile_completed = FALSE
WHERE profile_completed = TRUE
  AND (NULLIF(TRIM(address_line_2), '') IS NULL
    OR NULLIF(TRIM(landmark), '') IS NULL
    OR address_line_2 = '-'
    OR landmark = '-');
