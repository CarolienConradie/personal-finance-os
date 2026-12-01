-- An occurrence moved by hand keeps the date the schedule gave it, so rebuilding the
-- schedule treats the moved occurrence as that slot instead of deleting it (income) or
-- adding a second copy on the original date (obligations). Null means never moved.
ALTER TABLE "income_occurrences" ADD COLUMN "scheduled_date" TIMESTAMP(3);
ALTER TABLE "recurring_occurrences" ADD COLUMN "scheduled_date" TIMESTAMP(3);
