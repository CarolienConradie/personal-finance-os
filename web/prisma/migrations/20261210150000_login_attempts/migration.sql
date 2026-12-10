-- Failed sign-ins were counted in memory, so each serverless instance had its own
-- count and a cold start emptied it. Counting them here gives every instance the
-- same number.
CREATE TABLE "login_attempts" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "reset_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "login_attempts_reset_at_idx" ON "login_attempts"("reset_at");
