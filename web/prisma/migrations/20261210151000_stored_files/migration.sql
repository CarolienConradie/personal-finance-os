-- Uploaded statements and payslips were written to disk, which on Vercel is /tmp:
-- each instance has its own and it does not last, so reading a payslip again later
-- could fail. They are kept here now. "path" is the value already stored in
-- payslips.stored_path and import_batches.stored_path.
CREATE TABLE "stored_files" (
    "path" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("path")
);
