import "dotenv/config";
import { Client } from "pg";

interface VerificationRow {
  customers_with_multiple_open_loans: number;
  invalid_paid_off_loans: number;
  invalid_active_loans: number;
  invalid_contribution_splits: number;
  invalid_repayment_splits: number;
  mismatched_contribution_repayments: number;
  invalid_savings_applications: number;
}

const connectionString = process.env.DIRECT_URL?.trim() ?? process.env.DATABASE_URL?.trim();
if (!connectionString) {
  throw new Error("DIRECT_URL or DATABASE_URL is required for the loan verification check.");
}

async function main() {
  const client = new Client({
    connectionString,
    application_name: "davchuks-loan-verification",
  });

  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    const result = await client.query<VerificationRow>(`
      SELECT
        (
          SELECT COUNT(*)::int
          FROM (
            SELECT "customerProfileId"
            FROM "loans"
            WHERE "status" IN ('REQUESTED', 'ACTIVE')
            GROUP BY "customerProfileId"
            HAVING COUNT(*) > 1
          ) duplicates
        ) AS customers_with_multiple_open_loans,
        (
          SELECT COUNT(*)::int
          FROM "loans"
          WHERE "status" = 'PAID_OFF'
            AND ("principalOutstanding" <> 0 OR "penaltyOutstanding" <> 0 OR "paidOffAt" IS NULL)
        ) AS invalid_paid_off_loans,
        (
          SELECT COUNT(*)::int
          FROM "loans"
          WHERE "status" = 'ACTIVE'
            AND ("principalAmount" IS NULL OR "dailyRepaymentAmount" IS NULL OR "approvedAt" IS NULL OR "repaymentStartDate" IS NULL)
        ) AS invalid_active_loans,
        (
          SELECT COUNT(*)::int
          FROM "contributions"
          WHERE "status" = 'COLLECTED'
            AND COALESCE("amount", 0) <> "savingsAmount" + "loanRepaymentAmount"
        ) AS invalid_contribution_splits,
        (
          SELECT COUNT(*)::int
          FROM "loan_repayments"
          WHERE "amount" <> "principalAmount" + "penaltyAmount"
        ) AS invalid_repayment_splits,
        (
          SELECT COUNT(*)::int
          FROM "loan_repayments" repayment
          JOIN "contributions" contribution ON contribution."id" = repayment."contributionId"
          WHERE repayment."amount" <> contribution."loanRepaymentAmount"
        ) AS mismatched_contribution_repayments,
        (
          SELECT COUNT(*)::int
          FROM "loan_savings_applications" application
          LEFT JOIN (
            SELECT "applicationId", SUM("amount") AS allocated
            FROM "loan_savings_application_months"
            GROUP BY "applicationId"
          ) months ON months."applicationId" = application."id"
          WHERE application."amount" <> COALESCE(months.allocated, 0)
        ) AS invalid_savings_applications
    `);
    await client.query("ROLLBACK");

    const row = result.rows[0];
    if (!row) throw new Error("The verification query returned no result.");

    const checks = {
      oneOpenLoanPerCustomer: row.customers_with_multiple_open_loans === 0,
      paidOffLoansAreSettled: row.invalid_paid_off_loans === 0,
      activeLoansHaveTerms: row.invalid_active_loans === 0,
      contributionSplitsBalance: row.invalid_contribution_splits === 0,
      repaymentSplitsBalance: row.invalid_repayment_splits === 0,
      repaymentsMatchContributions: row.mismatched_contribution_repayments === 0,
      savingsApplicationsBalance: row.invalid_savings_applications === 0,
    };

    console.log(JSON.stringify(checks, null, 2));
    if (Object.values(checks).some((passed) => !passed)) process.exitCode = 2;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Loan verification check failed.");
  process.exitCode = 1;
});
