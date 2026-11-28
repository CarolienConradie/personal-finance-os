-- Lets a single transaction be kept out of the budget without hiding it from
-- reports or balances. Used for discretionary top-ups (e.g. sweeping leftover
-- cash into savings) that should not eat into a budget envelope.
ALTER TABLE "transactions"
  ADD COLUMN "exclude_from_budget" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "transactions_exclude_from_budget_idx" ON "transactions"("exclude_from_budget");
