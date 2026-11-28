ALTER TABLE "transactions" DROP CONSTRAINT "transactions_import_batch_id_fkey",
ADD CONSTRAINT "transactions_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
