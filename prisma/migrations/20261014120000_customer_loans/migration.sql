-- Customer loans are additive. Existing contribution rows are backfilled as
-- 100% savings so historic balances and receipts retain their old meaning.
CREATE TYPE "LoanStatus" AS ENUM ('REQUESTED', 'ACTIVE', 'REJECTED', 'PAID_OFF');

ALTER TABLE "contributions"
  ADD COLUMN "savingsAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "loanRepaymentAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

UPDATE "contributions"
SET "savingsAmount" = COALESCE("amount", 0)
WHERE "status" = 'COLLECTED';

CREATE TABLE "loans" (
  "id" TEXT NOT NULL,
  "customerProfileId" TEXT NOT NULL,
  "status" "LoanStatus" NOT NULL DEFAULT 'REQUESTED',
  "requestedAmount" DECIMAL(12,2) NOT NULL,
  "principalAmount" DECIMAL(12,2),
  "principalOutstanding" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "penaltyOutstanding" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "savingsApplied" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "dailyRepaymentAmount" DECIMAL(12,2),
  "repaymentCreditBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "requestedById" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requestNote" TEXT,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "repaymentStartDate" DATE,
  "nextCoverageDate" DATE,
  "paidOffAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "disbursementMethod" "PayoutMethod",
  "disbursementNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loan_repayments" (
  "id" TEXT NOT NULL,
  "loanId" TEXT NOT NULL,
  "contributionId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "principalAmount" DECIMAL(12,2) NOT NULL,
  "penaltyAmount" DECIMAL(12,2) NOT NULL,
  "principalRemaining" DECIMAL(12,2) NOT NULL,
  "penaltyRemaining" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loan_repayments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loan_repayment_allocations" (
  "id" TEXT NOT NULL,
  "loanId" TEXT NOT NULL,
  "loanRepaymentId" TEXT NOT NULL,
  "coverageDate" DATE NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loan_repayment_allocations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loan_penalties" (
  "id" TEXT NOT NULL,
  "loanId" TEXT NOT NULL,
  "penaltyDate" DATE NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL DEFAULT 100,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loan_penalties_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loan_savings_applications" (
  "id" TEXT NOT NULL,
  "loanId" TEXT NOT NULL,
  "contributionPlanId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "appliedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loan_savings_applications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loan_savings_application_months" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "monthStart" DATE NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "creditAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loan_savings_application_months_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "loans_one_open_per_customer_idx"
  ON "loans" ("customerProfileId")
  WHERE "status" IN ('REQUESTED', 'ACTIVE');
CREATE INDEX "loans_customerProfileId_status_idx" ON "loans"("customerProfileId", "status");
CREATE INDEX "loans_status_requestedAt_idx" ON "loans"("status", "requestedAt");
CREATE INDEX "loans_requestedById_idx" ON "loans"("requestedById");
CREATE INDEX "loans_approvedById_idx" ON "loans"("approvedById");
CREATE UNIQUE INDEX "loan_repayments_contributionId_key" ON "loan_repayments"("contributionId");
CREATE INDEX "loan_repayments_loanId_createdAt_idx" ON "loan_repayments"("loanId", "createdAt");
CREATE UNIQUE INDEX "loan_repayment_allocations_loanId_coverageDate_key" ON "loan_repayment_allocations"("loanId", "coverageDate");
CREATE INDEX "loan_repayment_allocations_loanRepaymentId_idx" ON "loan_repayment_allocations"("loanRepaymentId");
CREATE INDEX "loan_repayment_allocations_coverageDate_idx" ON "loan_repayment_allocations"("coverageDate");
CREATE UNIQUE INDEX "loan_penalties_loanId_penaltyDate_key" ON "loan_penalties"("loanId", "penaltyDate");
CREATE INDEX "loan_penalties_penaltyDate_idx" ON "loan_penalties"("penaltyDate");
CREATE INDEX "loan_savings_applications_loanId_idx" ON "loan_savings_applications"("loanId");
CREATE INDEX "loan_savings_applications_contributionPlanId_idx" ON "loan_savings_applications"("contributionPlanId");
CREATE INDEX "loan_savings_applications_appliedById_idx" ON "loan_savings_applications"("appliedById");
CREATE UNIQUE INDEX "loan_savings_application_months_applicationId_monthStart_key" ON "loan_savings_application_months"("applicationId", "monthStart");
CREATE INDEX "loan_savings_application_months_monthStart_idx" ON "loan_savings_application_months"("monthStart");

ALTER TABLE "loans" ADD CONSTRAINT "loans_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loans" ADD CONSTRAINT "loans_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loans" ADD CONSTRAINT "loans_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_contributionId_fkey" FOREIGN KEY ("contributionId") REFERENCES "contributions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_repayment_allocations" ADD CONSTRAINT "loan_repayment_allocations_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_repayment_allocations" ADD CONSTRAINT "loan_repayment_allocations_loanRepaymentId_fkey" FOREIGN KEY ("loanRepaymentId") REFERENCES "loan_repayments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_penalties" ADD CONSTRAINT "loan_penalties_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_savings_applications" ADD CONSTRAINT "loan_savings_applications_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_savings_applications" ADD CONSTRAINT "loan_savings_applications_contributionPlanId_fkey" FOREIGN KEY ("contributionPlanId") REFERENCES "contribution_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_savings_applications" ADD CONSTRAINT "loan_savings_applications_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loan_savings_application_months" ADD CONSTRAINT "loan_savings_application_months_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_savings_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loans" ADD CONSTRAINT "loans_positive_requested_amount" CHECK ("requestedAmount" > 0);
ALTER TABLE "loans" ADD CONSTRAINT "loans_nonnegative_balances" CHECK ("principalOutstanding" >= 0 AND "penaltyOutstanding" >= 0 AND "savingsApplied" >= 0 AND "repaymentCreditBalance" >= 0);
ALTER TABLE "loans" ADD CONSTRAINT "loans_approved_state_is_complete" CHECK (
  "status" IN ('REQUESTED', 'REJECTED') OR (
    "principalAmount" IS NOT NULL AND "principalAmount" > 0 AND
    "dailyRepaymentAmount" IS NOT NULL AND "dailyRepaymentAmount" > 0 AND
    "approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL AND
    "repaymentStartDate" IS NOT NULL AND "disbursementMethod" IS NOT NULL AND
    "savingsApplied" <= "principalAmount"
  )
);
ALTER TABLE "loans" ADD CONSTRAINT "loans_paid_off_state_is_settled" CHECK (
  "status" <> 'PAID_OFF' OR (
    "principalOutstanding" = 0 AND "penaltyOutstanding" = 0 AND "paidOffAt" IS NOT NULL
  )
);
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_valid_amounts" CHECK (
  "amount" > 0 AND "principalAmount" >= 0 AND "penaltyAmount" >= 0 AND
  "amount" = "principalAmount" + "penaltyAmount" AND
  "principalRemaining" >= 0 AND "penaltyRemaining" >= 0
);
ALTER TABLE "loan_repayment_allocations" ADD CONSTRAINT "loan_repayment_allocations_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "loan_penalties" ADD CONSTRAINT "loan_penalties_fixed_amount" CHECK ("amount" = 100);
ALTER TABLE "loan_savings_applications" ADD CONSTRAINT "loan_savings_applications_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "loan_savings_application_months" ADD CONSTRAINT "loan_savings_application_months_valid_amounts" CHECK (
  "amount" > 0 AND "creditAmount" >= 0 AND "creditAmount" <= "amount"
);
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_valid_amount_split" CHECK (
  "savingsAmount" >= 0 AND "loanRepaymentAmount" >= 0 AND
  ("status" = 'MISSED' OR "amount" = "savingsAmount" + "loanRepaymentAmount")
);

-- The application uses Prisma over a direct Postgres connection. Keep these
-- financial tables private from Supabase's Data API, including projects where
-- automatic public-schema grants are still enabled.
ALTER TABLE "loans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_repayments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_repayment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_penalties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_savings_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_savings_application_months" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  "loans",
  "loan_repayments",
  "loan_repayment_allocations",
  "loan_penalties",
  "loan_savings_applications",
  "loan_savings_application_months"
FROM anon, authenticated;
