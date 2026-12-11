CREATE TABLE "paper_card_opening_balances" (
  "contributionPlanId" TEXT PRIMARY KEY,
  "amount" DECIMAL(12,2) NOT NULL CHECK ("amount" >= 0),
  "sourceReference" TEXT NOT NULL CHECK (length(trim("sourceReference")) BETWEEN 1 AND 160),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("contributionPlanId") REFERENCES "contribution_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "paper_card_opening_balances" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "paper_card_opening_balances" FROM PUBLIC, anon, authenticated;

ALTER TABLE "payouts" ADD COLUMN "paperCardAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_paper_card_amount_valid"
  CHECK ("paperCardAmount" >= 0 AND ("paperCardAmount" = 0 OR "paperCardAmount" <= "customerAmount"));

ALTER TABLE "loan_savings_applications" ADD COLUMN "paperCardAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "loan_savings_applications" ADD CONSTRAINT "loan_savings_paper_card_amount_valid"
  CHECK ("paperCardAmount" BETWEEN 0 AND "amount");
