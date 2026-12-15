-- One list of watched groups. Open groups are read without an account; closed groups are handed
-- to an account that is a member (automatically, or chosen by hand).
ALTER TABLE targets ADD COLUMN IF NOT EXISTS assign TEXT NOT NULL DEFAULT 'auto' CHECK (assign IN ('auto', 'manual'));
-- Accounts that turned out not to be members of this group (skipped by automatic assignment).
ALTER TABLE targets ADD COLUMN IF NOT EXISTS no_access_accounts INTEGER[] NOT NULL DEFAULT '{}';

-- Groups added under an account before this change join the list as manual assignments.
UPDATE targets SET public_watch = TRUE, assign = 'manual' WHERE account_id IS NOT NULL;

-- Deleting an account must not delete its groups: they go back to automatic assignment.
ALTER TABLE targets DROP CONSTRAINT IF EXISTS targets_account_id_fkey;
ALTER TABLE targets ADD CONSTRAINT targets_account_id_fkey FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL;
