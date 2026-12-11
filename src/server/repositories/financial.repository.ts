import { prisma } from "@/lib/prisma";
import { today } from "@/lib/date";
import { calculateAvailableBalance } from "@/lib/financial-metrics";

export async function getFinancialOverview() {
  const businessDate = today();
  const [summary, paidToday, savings, loanSavings, paperCardSavings] = await Promise.all([
    prisma.businessFinancialSummary.findUniqueOrThrow({
      where: { id: "default" },
    }),
    prisma.payout.aggregate({
      where: { payoutDate: businessDate },
      _sum: { customerAmount: true },
    }),
    prisma.contribution.aggregate({ where: { status: "COLLECTED" }, _sum: { savingsAmount: true } }),
    prisma.loanSavingsApplication.aggregate({ _sum: { amount: true } }),
    prisma.paperCardOpeningBalance.aggregate({ _sum: { amount: true } }),
  ]);

  const lifetimeCollections = Number(summary.lifetimeCollections);
  const grossSavingsClosedByPayouts = Number(summary.grossSavingsClosed);
  const paidOutToCustomersAllTime = Number(summary.paidOutToCustomers);
  const availableSavings = calculateAvailableBalance(
    Number(savings._sum.savingsAmount ?? 0) + Number(paperCardSavings._sum.amount ?? 0),
    grossSavingsClosedByPayouts + Number(loanSavings._sum.amount ?? 0),
  );

  return {
    lifetimeCollections,
    availableBalance: availableSavings,
    activeSavings: availableSavings,
    paidOutToday: Number(paidToday._sum.customerAmount ?? 0),
    paidOutToCustomersAllTime,
    commissionEarned: Number(summary.commissionEarned),
  };
}

/** Current customer portfolio balance, plus this Agent's own payouts today. */
export async function getAgentFinancialOverview(agentId: string) {
  const businessDate = today();
  const [row] = await prisma.$queryRaw<Array<{
    lifetimeCollections: unknown;
    paperCardSavings: unknown;
    grossClosed: unknown;
    savingsAppliedToLoans: unknown;
    paidOutToday: unknown;
  }>>`
    SELECT
      COALESCE((
        SELECT SUM(c."savingsAmount")
        FROM contributions c
        JOIN customer_profiles cp ON cp.id = c."customerProfileId"
        WHERE cp."assignedAgentId" = ${agentId} AND c.status = 'COLLECTED'
      ), 0) AS "lifetimeCollections",
      COALESCE((
        SELECT SUM(b.amount)
        FROM paper_card_opening_balances b
        JOIN contribution_plans plan ON plan.id = b."contributionPlanId"
        JOIN customer_profiles cp ON cp.id = plan."customerProfileId"
        WHERE cp."assignedAgentId" = ${agentId}
      ), 0) AS "paperCardSavings",
      COALESCE((
        SELECT SUM(p."grossSavings")
        FROM payouts p
        JOIN customer_profiles cp ON cp.id = p."customerProfileId"
        WHERE cp."assignedAgentId" = ${agentId}
      ), 0) AS "grossClosed",
      COALESCE((
        SELECT SUM(lsa.amount)
        FROM loan_savings_applications lsa
        JOIN loans l ON l.id = lsa."loanId"
        JOIN customer_profiles cp ON cp.id = l."customerProfileId"
        WHERE cp."assignedAgentId" = ${agentId}
      ), 0) AS "savingsAppliedToLoans",
      COALESCE((
        SELECT SUM(p."customerAmount")
        FROM payouts p
        WHERE p."approvedById" = ${agentId} AND p."payoutDate" = ${businessDate}
      ), 0) AS "paidOutToday"
  `;

  return {
    customersSavingsBalance: calculateAvailableBalance(
      Number(row?.lifetimeCollections ?? 0) + Number(row?.paperCardSavings ?? 0),
      Number(row?.grossClosed ?? 0) + Number(row?.savingsAppliedToLoans ?? 0),
    ),
    paidOutToday: Number(row?.paidOutToday ?? 0),
  };
}
