import "server-only";
import { prisma } from "@/lib/prisma";
import { toDateOnly, today } from "@/lib/date";
import { generateReceiptNumber } from "@/lib/receipt-number";
import { recordPayoutSchema, type RecordPayoutInput } from "@/validations/payout";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import {
  lockCustomerFinancialState,
  runFinancialTransaction,
} from "@/lib/financial-transaction";
import { isUniqueConstraintConflict } from "@/lib/prisma-errors";
import {
  createAuditLog,
  type AuditActorContext,
} from "@/server/services/audit.service";
import { buildPayoutMonthOptions } from "@/lib/payout-selection";
import { planSavingsPayout, remainingPaperCardBalance, roundMoney } from "@/lib/paper-card-savings";

export async function recordPayout(
  input: RecordPayoutInput,
  processedById: string,
  audit: AuditActorContext,
): Promise<ActionResult<{
  payoutId: string;
  receiptNumber: string;
  grossSavings: number;
  commissionAmount: number;
  customerAmount: number;
  remainingBalance: number;
}>> {
  const parsed = recordPayoutSchema.safeParse(input);
  if (!parsed.success) return fail("Please correct the highlighted fields.");

  const { contributionPlanId, clientRequestId, mode, requestedMonths, requestedPaperCardAmount, reviewedPayout, payoutMethod, payoutDate, note } = parsed.data;
  const closePeriod = mode === "FULL";
  const effectivePayoutDate = toDateOnly(payoutDate);
  if (effectivePayoutDate > today()) return fail("A payout cannot be dated in the future.");

  // This read discovers the stable customer key needed for the advisory lock.
  // Every balance/status value is re-read after the lock inside the transaction.
  const planIdentity = await prisma.contributionPlan.findUnique({
    where: { id: contributionPlanId },
    select: { customerProfileId: true },
  });
  if (!planIdentity) return fail("Savings plan not found.");

  const receiptNumber = await generateReceiptNumber();
  try {
    const result = await runFinancialTransaction(async (tx) => {
      await lockCustomerFinancialState(tx, planIdentity.customerProfileId);

      const activeLoan = await tx.loan.findFirst({
        where: { customerProfileId: planIdentity.customerProfileId, status: "ACTIVE" },
        select: { id: true },
      });
      if (activeLoan) {
        return { success: false as const, error: "This customer has an outstanding loan. Clear the loan before recording a payout." };
      }

      const previous = await tx.payout.findUnique({ where: { clientRequestId } });
      if (previous) {
        if (previous.contributionPlanId !== contributionPlanId || previous.approvedById !== processedById) {
          return { success: false as const, error: "This payout request has already been used." };
        }
        return { success: true as const, payout: previous, grossSavings: Number(previous.grossSavings), commissionAmount: Number(previous.commissionAmount), customerAmount: Number(previous.customerAmount) };
      }

      const plan = await tx.contributionPlan.findUnique({
        where: { id: contributionPlanId },
        include: {
          paperCardOpeningBalance: { select: { amount: true } },
          payouts: { select: { paperCardAmount: true } },
          loanSavingsApplications: { select: { paperCardAmount: true } },
          customerProfile: { select: { assignedAgentId: true } },
        },
      });
      if (!plan) return { success: false as const, error: "Savings plan not found." };
      if (plan.status !== "ACTIVE") {
        return { success: false as const, error: plan.status === "PAID_OUT"
          ? "This customer has already been paid out for this savings period."
          : "This savings period is not available for payout." };
      }

      const allocations = await tx.contributionAllocation.findMany({
          where: { contributionPlanId },
          orderBy: { coverageDate: "asc" },
          select: { id: true, coverageDate: true, amount: true },
        });
      const monthlyRates = await tx.contributionMonthRate.findMany({ where: { contributionPlanId } });
      const priorPayoutMonths = await tx.payoutMonth.findMany({
          where: { payout: { contributionPlanId } },
          select: { monthStart: true, grossSavings: true, creditAmount: true, commissionAmount: true },
        });
      const priorSavingsApplicationMonths = await tx.loanSavingsApplicationMonth.findMany({
          where: { application: { contributionPlanId } },
          select: { monthStart: true, amount: true, creditAmount: true },
        });
      const settings = await tx.businessSettings.upsert({
          where: { id: "default" },
          create: { id: "default" },
          update: {},
        });
      if (audit.actorRole === "AGENT" && (!settings.agentPayoutEnabled || plan.customerProfile.assignedAgentId !== processedById)) {
        return { success: false as const, error: "You are not allowed to pay out this customer." };
      }

      const availableMonths = buildPayoutMonthOptions({
        allocations,
        rates: monthlyRates,
        planDailyAmount: plan.dailyAmount,
        creditBalance: plan.creditBalance,
        nextCoverageDate: plan.nextCoverageDate,
        priorPayoutMonths,
        priorSavingsApplicationMonths,
      });
      const selected = planSavingsPayout({
        months: availableMonths, mode, requestedMonths, commissionDays: settings.commissionDays,
        fundedDays: allocations.length, minimumPayoutSlots: settings.minimumPayoutSlots,
        paperCardBalance: remainingPaperCardBalance(plan),
        requestedPaperCardAmount: requestedPaperCardAmount ?? 0,
      });
      if (selected.error) return { success: false as const, error: selected.error };
      if (selected.paperCardAmount > 0 && effectivePayoutDate < plan.startDate) {
        return { success: false as const, error: "A paper-card payout cannot be dated before the opening balance was recorded." };
      }
      if ((plan.paperCardOpeningBalance && !reviewedPayout) || (reviewedPayout && (
        reviewedPayout.paperCardAmount !== selected.paperCardAmount ||
        reviewedPayout.customerAmount !== selected.customerAmount ||
        reviewedPayout.commissionAmount !== roundMoney(selected.commissionAmount) ||
        reviewedPayout.remainingBalance !== selected.remainingBalance
      ))) {
        return { success: false as const, error: "The payout has changed. Close and reopen the form to review the updated amounts." };
      }
      const lastCoveredDate = closePeriod ? allocations.at(-1)?.coverageDate ?? null : null;
      const creditConsumed = selected.breakdown.reduce((sum, month) => sum + month.creditConsumed, 0);
      const payout = await tx.payout.create({
        data: {
          contributionPlanId,
          customerProfileId: plan.customerProfileId,
          totalSavings: selected.grossSavings,
          grossSavings: selected.grossSavings,
          paperCardAmount: selected.paperCardAmount,
          commissionAmount: selected.commissionAmount,
          customerAmount: selected.customerAmount,
          commissionDays: settings.commissionDays,
          minimumPayoutSlots: settings.minimumPayoutSlots,
          lastCoveredDate,
          scope: mode,
          remainingBalance: selected.remainingBalance,
          payoutMethod,
          payoutDate: effectivePayoutDate,
          approvedById: processedById,
          receiptNumber,
          clientRequestId,
          note: note || null,
        },
      });

      for (const month of selected.breakdown) {
        await tx.payoutMonth.create({
          data: {
            payoutId: payout.id,
            monthStart: month.monthStart,
            dailyAmount: month.dailyAmount,
            grossSavings: month.grossSavings,
            commissionAmount: month.commissionAmount,
            customerAmount: month.customerAmount,
            fundedSlots: month.fundedSlots,
            creditAmount: month.creditConsumed,
          },
        });
      }

      await tx.contributionPlan.update({
        where: { id: contributionPlanId },
        data: closePeriod
          ? { status: "PAID_OUT", endedAt: effectivePayoutDate, creditBalance: 0 }
          : creditConsumed > 0
            ? { creditBalance: Math.round((Number(plan.creditBalance) - creditConsumed) * 100) / 100 }
            : {},
      });
      await createAuditLog(tx, {
        actorId: audit.actorId,
        actorRole: audit.actorRole,
        action: "PAYOUT_COMPLETED",
        outcome: "SUCCESS",
        entityType: "Payout",
        entityId: payout.id,
        summary: "Customer payout completed.",
        metadata: {
          customerProfileId: plan.customerProfileId,
          contributionPlanId,
          receiptNumber,
          scope: mode,
          selectedMonths: selected.breakdown.map((month) => month.key).join(","),
          grossSavings: selected.grossSavings,
          paperCardAmount: selected.paperCardAmount,
          commissionAmount: selected.commissionAmount,
          customerAmount: selected.customerAmount,
          remainingBalance: selected.remainingBalance,
          payoutMethod,
          payoutDate: effectivePayoutDate.toISOString().slice(0, 10),
        },
      }, audit);
      return {
        success: true as const,
        payout,
        grossSavings: selected.grossSavings,
        commissionAmount: selected.commissionAmount,
        customerAmount: selected.customerAmount,
      };
    });

    if (!result.success) return fail(result.error);
    return ok({
      payoutId: result.payout.id,
      receiptNumber: result.payout.receiptNumber,
      grossSavings: result.grossSavings,
      commissionAmount: result.commissionAmount,
      customerAmount: result.customerAmount,
      remainingBalance: Number(result.payout.remainingBalance),
    });
  } catch (error) {
    if (isUniqueConstraintConflict(error)) {
      return fail("This payout could not be recorded because its receipt or selected savings already exist.");
    }
    throw error;
  }
}
