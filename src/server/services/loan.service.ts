import "server-only";
import { remainingPaperCardBalance } from "@/lib/paper-card-savings";

import type { Prisma } from "@/generated/prisma/client";
import { addDaysToDate, today, toDateOnly } from "@/lib/date";
import { lockCustomerFinancialState, runFinancialTransaction } from "@/lib/financial-transaction";
import {
  LOAN_ELIGIBILITY_CONTRIBUTIONS,
  MISSED_LOAN_PAYMENT_PENALTY,
  money,
} from "@/lib/loan-accounting";
import { buildPayoutMonthOptions } from "@/lib/payout-selection";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { createAuditLog, type AuditActorContext } from "@/server/services/audit.service";
import {
  grantLoanSchema,
  rejectLoanSchema,
  requestLoanSchema,
  type GrantLoanInput,
  type RejectLoanInput,
  type RequestLoanInput,
} from "@/validations/loan";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PAGE_SIZE, toSkipTake } from "@/lib/pagination";
import {
  buildLoanDecisionNotification,
  buildLoanRequestAdminNotification,
} from "@/lib/loan-notifications";

export async function getLifetimeSuccessfulContributions(customerProfileId: string) {
  const aggregate = await prisma.contribution.aggregate({
    where: { customerProfileId, status: "COLLECTED" },
    _sum: { amount: true },
  });
  return Number(aggregate._sum.amount ?? 0);
}

export async function requestLoan(
  input: RequestLoanInput,
  actorId: string,
  audit: AuditActorContext,
): Promise<ActionResult<{ loanId: string }>> {
  const parsed = requestLoanSchema.safeParse(input);
  if (!parsed.success) return fail("Please correct the highlighted fields.");

  return runFinancialTransaction(async (tx) => {
    await lockCustomerFinancialState(tx, parsed.data.customerProfileId);
    const customer = await tx.customerProfile.findUnique({
      where: { id: parsed.data.customerProfileId },
      include: { user: { select: { name: true } } },
    });
    if (!customer) return fail("Customer not found.");

    const existing = await tx.loan.findFirst({
      where: { customerProfileId: customer.id, status: { in: ["REQUESTED", "ACTIVE"] } },
    });
    if (existing) return fail(existing.status === "ACTIVE"
      ? "This customer still has an outstanding loan. It must be cleared before another loan."
      : "This customer already has a loan request waiting for review.");

    const lifetime = await tx.contribution.aggregate({
      where: { customerProfileId: customer.id, status: "COLLECTED" },
      _sum: { amount: true },
    });
    if (Number(lifetime._sum.amount ?? 0) < LOAN_ELIGIBILITY_CONTRIBUTIONS) {
      return fail(`This customer needs at least ₦${LOAN_ELIGIBILITY_CONTRIBUTIONS.toLocaleString()} in lifetime successful contributions before requesting a loan.`);
    }

    const loan = await tx.loan.create({
      data: {
        customerProfileId: customer.id,
        requestedAmount: parsed.data.amount,
        requestedById: actorId,
        requestNote: parsed.data.note || null,
      },
    });
    const admins = await tx.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { id: true },
    });
    if (admins.length > 0) {
      const notification = buildLoanRequestAdminNotification({
        customerName: customer.user.name,
        customerCode: customer.customerCode,
        amount: parsed.data.amount,
        customerProfileId: customer.id,
      });
      await tx.notification.createMany({
        data: admins.map(({ id }) => ({ recipientId: id, ...notification })),
      });
    }
    await createAuditLog(tx, {
      ...audit,
      action: "LOAN_REQUESTED",
      outcome: "SUCCESS",
      entityType: "Loan",
      entityId: loan.id,
      summary: "Customer loan requested for Admin review.",
      metadata: { customerProfileId: customer.id, amount: parsed.data.amount },
    }, audit);
    return ok({ loanId: loan.id });
  });
}

type LoanSavingsReader = Pick<Prisma.TransactionClient, "contributionPlan">;

async function activePlanSavings(db: LoanSavingsReader, customerProfileId: string) {
  const plan = await db.contributionPlan.findFirst({
    where: { customerProfileId, status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    include: {
      allocations: { orderBy: { coverageDate: "asc" }, select: { id: true, coverageDate: true, amount: true } },
      monthlyRates: true,
      paperCardOpeningBalance: { select: { amount: true } },
      payouts: { select: { paperCardAmount: true, months: { select: { monthStart: true, grossSavings: true, creditAmount: true, commissionAmount: true } } } },
      loanSavingsApplications: { select: { paperCardAmount: true, months: { select: { monthStart: true, amount: true, creditAmount: true } } } },
    },
  });
  if (!plan) return { plan: null, months: [], paperCardBalance: 0 };
  return {
    plan,
    paperCardBalance: remainingPaperCardBalance(plan),
    months: buildPayoutMonthOptions({
      allocations: plan.allocations,
      rates: plan.monthlyRates,
      planDailyAmount: plan.dailyAmount,
      creditBalance: plan.creditBalance,
      nextCoverageDate: plan.nextCoverageDate,
      priorPayoutMonths: plan.payouts.flatMap((payout) => payout.months),
      priorSavingsApplicationMonths: plan.loanSavingsApplications.flatMap((application) => application.months),
    }),
  };
}

export async function getLoanEligibility(customerProfileId: string) {
  const [lifetimeContributions, openLoan, latestRejectedLoan, savings] = await Promise.all([
    getLifetimeSuccessfulContributions(customerProfileId),
    getOpenLoanSnapshot(customerProfileId),
    prisma.loan.findFirst({
      where: { customerProfileId, status: "REJECTED" },
      orderBy: [{ rejectedAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        requestedAmount: true,
        rejectedAt: true,
        reviewNote: true,
      },
    }),
    activePlanSavings(prisma, customerProfileId),
  ]);
  return {
    lifetimeContributions,
    eligible: lifetimeContributions >= LOAN_ELIGIBILITY_CONTRIBUTIONS && !openLoan,
    minimumContributions: LOAN_ELIGIBILITY_CONTRIBUTIONS,
    openLoan,
    latestRejectedLoan,
    availableSavings: money(savings.months.reduce((sum, month) => sum + month.grossSavings, savings.paperCardBalance)),
  };
}

export async function getOpenLoanSnapshot(customerProfileId: string) {
  const loan = await prisma.loan.findFirst({
    where: { customerProfileId, status: { in: ["REQUESTED", "ACTIVE"] } },
    include: {
      repayments: { orderBy: { createdAt: "desc" }, take: 5 },
      repaymentAllocations: { orderBy: { coverageDate: "asc" }, select: { coverageDate: true } },
      penalties: { orderBy: { penaltyDate: "desc" } },
    },
    orderBy: { requestedAt: "desc" },
  });
  if (!loan) return null;
  const projected = projectPenaltyState(loan);
  return { ...loan, ...projected };
}

function projectPenaltyState(loan: {
  status: string;
  repaymentStartDate: Date | null;
  penaltyOutstanding: unknown;
  repaymentAllocations: { coverageDate: Date }[];
  penalties: { penaltyDate: Date }[];
}) {
  if (loan.status !== "ACTIVE" || !loan.repaymentStartDate) {
    return { projectedPenaltyOutstanding: Number(loan.penaltyOutstanding), projectedPenaltyDates: loan.penalties.map((row) => row.penaltyDate) };
  }
  const yesterday = addDaysToDate(today(), -1);
  const covered = new Set(loan.repaymentAllocations.map((row) => row.coverageDate.toISOString().slice(0, 10)));
  const existing = new Set(loan.penalties.map((row) => row.penaltyDate.toISOString().slice(0, 10)));
  const projectedPenaltyDates = loan.penalties.map((row) => row.penaltyDate);
  let cursor = loan.repaymentStartDate;
  let missing = 0;
  while (cursor <= yesterday && missing < 3_660) {
    const key = cursor.toISOString().slice(0, 10);
    if (!covered.has(key) && !existing.has(key)) {
      projectedPenaltyDates.push(cursor);
      missing += 1;
    }
    cursor = addDaysToDate(cursor, 1);
  }
  return {
    projectedPenaltyOutstanding: money(Number(loan.penaltyOutstanding) + missing * MISSED_LOAN_PAYMENT_PENALTY),
    projectedPenaltyDates: projectedPenaltyDates.sort((left, right) => right.getTime() - left.getTime()),
  };
}

export async function grantLoan(
  input: GrantLoanInput,
  adminId: string,
  audit: AuditActorContext,
): Promise<ActionResult<{ loanId: string }>> {
  const parsed = grantLoanSchema.safeParse(input);
  if (!parsed.success) return fail("Please correct the highlighted fields.");
  if (parsed.data.savingsToApply > 0 && !parsed.data.confirmSavingsApplication) {
    return fail("Confirm that the displayed savings amount should be applied to this loan.");
  }
  const disbursementDate = toDateOnly(parsed.data.disbursementDate);
  if (disbursementDate > today()) return fail("The loan cannot be dated in the future.");

  return runFinancialTransaction(async (tx) => {
    await lockCustomerFinancialState(tx, parsed.data.customerProfileId);
    const lifetime = await tx.contribution.aggregate({
      where: { customerProfileId: parsed.data.customerProfileId, status: "COLLECTED" },
      _sum: { amount: true },
    });
    if (Number(lifetime._sum.amount ?? 0) < LOAN_ELIGIBILITY_CONTRIBUTIONS) {
      return fail(`This customer has not reached ₦${LOAN_ELIGIBILITY_CONTRIBUTIONS.toLocaleString()} in lifetime successful contributions.`);
    }

    const existing = await tx.loan.findFirst({
      where: { customerProfileId: parsed.data.customerProfileId, status: { in: ["REQUESTED", "ACTIVE"] } },
      include: {
        requestedBy: { select: { id: true, role: true } },
        customerProfile: { include: { user: { select: { name: true } } } },
      },
    });
    if (parsed.data.requestId) {
      if (!existing || existing.id !== parsed.data.requestId || existing.status !== "REQUESTED") {
        return fail("This loan request is no longer available for approval.");
      }
    } else if (existing) {
      return fail(existing.status === "ACTIVE"
        ? "This customer must clear the current loan before another is granted."
        : "Review the existing loan request instead of creating another loan.");
    }

    const savings = await activePlanSavings(tx, parsed.data.customerProfileId);
    const availableSavings = money(savings.months.reduce((sum, month) => sum + month.grossSavings, savings.paperCardBalance));
    const savingsToApply = money(parsed.data.savingsToApply);
    if (savingsToApply > parsed.data.amount) return fail("Savings applied cannot exceed the loan amount.");
    if (savingsToApply > availableSavings) return fail("The savings balance changed. Refresh and choose an amount within the current available savings.");

    const repaymentStartDate = addDaysToDate(disbursementDate, 1);
    const startingOutstanding = money(parsed.data.amount - savingsToApply);
    const immediatelyPaidOff = startingOutstanding === 0;
    const loan = existing
      ? await tx.loan.update({
          where: { id: existing.id },
          data: {
            status: immediatelyPaidOff ? "PAID_OFF" : "ACTIVE",
            principalAmount: parsed.data.amount,
            principalOutstanding: startingOutstanding,
            savingsApplied: savingsToApply,
            dailyRepaymentAmount: parsed.data.dailyRepaymentAmount,
            approvedById: adminId,
            approvedAt: new Date(),
            repaymentStartDate,
            nextCoverageDate: repaymentStartDate,
            paidOffAt: immediatelyPaidOff ? new Date() : null,
            disbursementMethod: parsed.data.disbursementMethod,
            disbursementNote: parsed.data.note || null,
          },
        })
      : await tx.loan.create({
          data: {
            customerProfileId: parsed.data.customerProfileId,
            requestedAmount: parsed.data.amount,
            principalAmount: parsed.data.amount,
            principalOutstanding: startingOutstanding,
            savingsApplied: savingsToApply,
            dailyRepaymentAmount: parsed.data.dailyRepaymentAmount,
            requestedById: adminId,
            approvedById: adminId,
            status: immediatelyPaidOff ? "PAID_OFF" : "ACTIVE",
            approvedAt: new Date(),
            repaymentStartDate,
            nextCoverageDate: repaymentStartDate,
            paidOffAt: immediatelyPaidOff ? new Date() : null,
            disbursementMethod: parsed.data.disbursementMethod,
            disbursementNote: parsed.data.note || null,
          },
        });

    if (savingsToApply > 0 && savings.plan) {
      const paperCardAmount = Math.min(savingsToApply, savings.paperCardBalance);
      const application = await tx.loanSavingsApplication.create({
        data: {
          loanId: loan.id,
          contributionPlanId: savings.plan.id,
          amount: savingsToApply,
          paperCardAmount,
          appliedById: adminId,
        },
      });
      let remaining = money(savingsToApply - paperCardAmount);
      let creditConsumed = 0;
      for (const month of savings.months) {
        if (remaining <= 0) break;
        const applied = Math.min(remaining, month.grossSavings);
        if (applied <= 0) continue;
        const monthCreditConsumed = Math.min(month.creditAmount, Math.max(0, applied - (month.allocationGross - month.settledGross)));
        await tx.loanSavingsApplicationMonth.create({
          data: { applicationId: application.id, monthStart: month.monthStart, amount: applied, creditAmount: monthCreditConsumed },
        });
        creditConsumed += monthCreditConsumed;
        remaining = money(remaining - applied);
      }
      if (creditConsumed > 0) {
        await tx.contributionPlan.update({
          where: { id: savings.plan.id },
          data: { creditBalance: money(Number(savings.plan.creditBalance) - creditConsumed) },
        });
      }
    }

    await createAuditLog(tx, {
      ...audit,
      action: existing ? "LOAN_APPROVED" : "LOAN_GRANTED",
      outcome: "SUCCESS",
      entityType: "Loan",
      entityId: loan.id,
      summary: existing ? "Customer loan request approved." : "Customer loan granted directly by Admin.",
      metadata: {
        customerProfileId: parsed.data.customerProfileId,
        principalAmount: parsed.data.amount,
        savingsApplied: savingsToApply,
        startingOutstanding,
        dailyRepaymentAmount: parsed.data.dailyRepaymentAmount,
      },
    }, audit);
    if (existing?.requestedBy.role === "AGENT") {
      await tx.notification.create({
        data: {
          recipientId: existing.requestedBy.id,
          ...buildLoanDecisionNotification({
            decision: "APPROVED",
            customerName: existing.customerProfile.user.name,
            amount: parsed.data.amount,
            loanId: loan.id,
          }),
        },
      });
    }
    return ok({ loanId: loan.id });
  });
}

export async function rejectLoan(
  input: RejectLoanInput,
  adminId: string,
  audit: AuditActorContext,
): Promise<ActionResult<{ loanId: string; customerProfileId: string }>> {
  const parsed = rejectLoanSchema.safeParse(input);
  if (!parsed.success) return fail("Give a short reason for rejecting this request.");
  return runFinancialTransaction(async (tx) => {
    const candidate = await tx.loan.findUnique({
      where: { id: parsed.data.loanId },
      include: {
        requestedBy: { select: { id: true, role: true } },
        customerProfile: { include: { user: { select: { name: true } } } },
      },
    });
    if (!candidate) return fail("This loan request is no longer waiting for review.");
    await lockCustomerFinancialState(tx, candidate.customerProfileId);
    const loan = await tx.loan.findUnique({ where: { id: parsed.data.loanId } });
    if (!loan || loan.status !== "REQUESTED") return fail("This loan request is no longer waiting for review.");
    await tx.loan.update({
      where: { id: loan.id },
      data: { status: "REJECTED", rejectedAt: new Date(), approvedById: adminId, reviewNote: parsed.data.reason },
    });
    await createAuditLog(tx, {
      ...audit,
      action: "LOAN_REJECTED",
      outcome: "SUCCESS",
      entityType: "Loan",
      entityId: loan.id,
      summary: "Customer loan request rejected.",
      metadata: { customerProfileId: loan.customerProfileId, reason: parsed.data.reason },
    }, audit);
    if (candidate.requestedBy.role === "AGENT") {
      await tx.notification.create({
        data: {
          recipientId: candidate.requestedBy.id,
          ...buildLoanDecisionNotification({
            decision: "REJECTED",
            customerName: candidate.customerProfile.user.name,
            amount: Number(candidate.requestedAmount),
            loanId: candidate.id,
          }),
        },
      });
    }
    return ok({ loanId: loan.id, customerProfileId: loan.customerProfileId });
  });
}

export async function syncLoanPenalties(
  tx: Prisma.TransactionClient,
  loan: {
    id: string;
    status: string;
    repaymentStartDate: Date | null;
    nextCoverageDate: Date | null;
    penaltyOutstanding: unknown;
  },
  asOf: Date,
) {
  if (loan.status !== "ACTIVE" || !loan.repaymentStartDate) return Number(loan.penaltyOutstanding);
  const through = addDaysToDate(toDateOnly(asOf), -1);
  let cursor = loan.repaymentStartDate;
  const covered = new Set((await tx.loanRepaymentAllocation.findMany({
    where: { loanId: loan.id, coverageDate: { lte: through } },
    select: { coverageDate: true },
  })).map((row) => row.coverageDate.toISOString().slice(0, 10)));
  const existing = new Set((await tx.loanPenalty.findMany({
    where: { loanId: loan.id, penaltyDate: { lte: through } },
    select: { penaltyDate: true },
  })).map((row) => row.penaltyDate.toISOString().slice(0, 10)));
  const missing: Date[] = [];
  while (cursor <= through && missing.length < 3_660) {
    const key = cursor.toISOString().slice(0, 10);
    if (!covered.has(key) && !existing.has(key)) missing.push(cursor);
    cursor = addDaysToDate(cursor, 1);
  }
  if (missing.length > 0) {
    await tx.loanPenalty.createMany({
      data: missing.map((penaltyDate) => ({ loanId: loan.id, penaltyDate, amount: MISSED_LOAN_PAYMENT_PENALTY })),
      skipDuplicates: true,
    });
    const added = missing.length * MISSED_LOAN_PAYMENT_PENALTY;
    await tx.loan.update({ where: { id: loan.id }, data: { penaltyOutstanding: { increment: added } } });
    return money(Number(loan.penaltyOutstanding) + added);
  }
  return Number(loan.penaltyOutstanding);
}

export async function listLoans(options?: {
  customerProfileId?: string;
  agentId?: string;
  status?: "REQUESTED" | "ACTIVE" | "REJECTED" | "PAID_OFF";
  page?: number;
  pageSize?: number;
}) {
  const where: Prisma.LoanWhereInput = {
    customerProfileId: options?.customerProfileId,
    status: options?.status,
    ...(options?.agentId ? { customerProfile: { assignedAgentId: options.agentId } } : {}),
  };
  const page = options?.page ?? 1;
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const { skip, take } = toSkipTake(page, pageSize);
  // These are independent read queries. Running them through Prisma's array
  // transaction makes the pg adapter overlap client.query() calls on one
  // checked-out client, which pg deprecates. The pool can safely serve them
  // independently; an exact snapshot is not required for display pagination.
  const [loans, totalCount] = await Promise.all([
    prisma.loan.findMany({
      where,
      include: {
        customerProfile: { include: { user: { select: { name: true, phone: true } }, assignedAgent: { select: { name: true } } } },
        requestedBy: { select: { name: true, role: true } },
        approvedBy: { select: { name: true } },
        repaymentAllocations: { select: { coverageDate: true } },
        penalties: { orderBy: { penaltyDate: "desc" } },
      },
      orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      skip,
      take,
    }),
    prisma.loan.count({ where }),
  ]);
  return {
    loans: loans.map((loan) => ({ ...loan, ...projectPenaltyState(loan) })),
    totalCount,
  };
}

export async function getLoanLedger(loanId: string) {
  const loan = await prisma.loan.findUnique({
    where: { id: loanId },
    include: {
      customerProfile: {
        include: {
          user: { select: { name: true, phone: true } },
          assignedAgent: { select: { id: true, name: true } },
        },
      },
      requestedBy: { select: { name: true, role: true } },
      approvedBy: { select: { name: true } },
      repayments: {
        orderBy: { createdAt: "asc" },
        include: {
          contribution: {
            select: {
              receiptNumber: true,
              amount: true,
              savingsAmount: true,
              collectionDate: true,
              paymentMethod: true,
              collectedBy: { select: { name: true } },
            },
          },
          allocations: { orderBy: { coverageDate: "asc" } },
        },
      },
      repaymentAllocations: { orderBy: { coverageDate: "asc" }, select: { coverageDate: true } },
      penalties: { orderBy: { penaltyDate: "asc" } },
      savingsApplications: {
        orderBy: { createdAt: "asc" },
        include: {
          appliedBy: { select: { name: true } },
          months: { orderBy: { monthStart: "asc" } },
        },
      },
    },
  });
  if (!loan) return null;
  return { ...loan, ...projectPenaltyState(loan) };
}
