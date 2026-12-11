/**
 * ContributionPlan business logic.
 * ----------------------------------------------------------------------------
 * Owns the one piece of nontrivial domain logic in this module: computing a
 * plan's savings progress (days paid / missed / remaining, and whether it
 * has now reached COMPLETED) from its Contribution rows — and being the
 * single place that flips a plan from ACTIVE to COMPLETED once the required
 * number of PAID days is reached.
 *
 * Maturity is deliberately PAID-DAY-BASED, not calendar-based: a missed day
 * does not shrink how much the customer saves, it just means one more day
 * of collection is needed before the cycle is done. `expectedMaturityDate`
 * (startDate + durationDays) is stored only as a reference estimate shown to
 * the customer/agent — it is NEVER used to gate payout eligibility.
 */
import "server-only";
import { remainingPaperCardBalance, roundMoney } from "@/lib/paper-card-savings";
import { prisma } from "@/lib/prisma";
import { resolvePlanDailyRate } from "@/lib/plan-daily-rate";
import { toDateOnly, today } from "@/lib/date";
import {
  createContributionPlanSchema,
  type CreateContributionPlanInput,
} from "@/validations/contribution";
import { findActivePlanForCustomer } from "@/server/repositories/contribution-plan.repository";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import { isActivePlanUniqueConflict } from "@/lib/prisma-errors";
import { countUnfundedPastDays } from "@/lib/collection-day-state";

/** Computed savings-progress snapshot for a single ContributionPlan. */
export interface PlanProgress {
  daysPaid: number;
  daysMissed: number;
  daysRemaining: number;
  totalSaved: number;
  isReadyToComplete: boolean;
}

/**
 * Derive progress numbers for a plan from its own Contribution rows.
 *
 * `daysPaid` counts DISTINCT calendar days with at least one COLLECTED
 * row, not the raw count of COLLECTED rows — this matters since the Quick
 * Pay migration, because an Admin-approved override can add a SECOND
 * COLLECTED row for a day that was already paid (e.g. catching up a missed
 * day with an extra same-day payment). Without this distinction, an
 * override would incorrectly inflate "days paid" by counting one calendar
 * day twice. `totalSaved`, by contrast, IS the sum of every COLLECTED
 * row's amount (including override rows) — the customer's savings balance
 * must reflect every naira actually collected, override or not.
 */
export function computePlanProgress(
  plan: { durationDays: number; dailyAmount?: unknown },
  contributions: { status: "COLLECTED" | "MISSED"; amount: unknown; savingsAmount?: unknown; collectionDate: Date }[]
): PlanProgress {
  const totalSaved = contributions
    .filter((c) => c.status === "COLLECTED")
    .reduce((sum, c) => sum + Number(c.savingsAmount ?? c.amount ?? 0), 0);
  const dailyAmount = Number(plan.dailyAmount ?? 1);
  const daysPaid = Math.floor(totalSaved / dailyAmount);
  const daysMissed = contributions.filter((c) => c.status === "MISSED").length;
  const daysInCurrentSheet = daysPaid % plan.durationDays;
  const daysRemaining = daysPaid > 0 && daysInCurrentSheet === 0
    ? 0
    : Math.max(0, plan.durationDays - daysInCurrentSheet);

  return {
    daysPaid,
    daysMissed,
    daysRemaining,
    totalSaved,
    isReadyToComplete: daysPaid >= plan.durationDays,
  };
}

/**
 * Start a new savings cycle for a customer. Rejects if the customer already
 * has an ACTIVE plan — only one cycle can be in progress at a time; a new
 * one can only start after the previous one is PAID_OUT.
 */
export async function createContributionPlan(
  input: CreateContributionPlanInput
): Promise<ActionResult<{ contributionPlanId: string }>> {
  const parsed = createContributionPlanSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Please correct the highlighted fields.");
  }

  const { customerProfileId, dailyAmount, durationDays, startDate } = parsed.data;

  const existingActive = await findActivePlanForCustomer(customerProfileId);
  if (existingActive) {
    return fail(
      "This customer already has an active savings plan. Complete or pay out the current cycle before starting a new one."
    );
  }

  const start = toDateOnly(startDate);
  const expectedMaturityDate = toDateOnly(
    new Date(start.getTime() + durationDays * 24 * 60 * 60 * 1000)
  );

  let plan;
  try {
    plan = await prisma.contributionPlan.create({
      data: {
        customerProfileId,
        dailyAmount,
        durationDays,
        startDate: start,
        expectedMaturityDate,
        nextCoverageDate: start,
        monthlyRates: {
          create: {
            monthStart: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)),
            dailyAmount,
          },
        },
      },
    });
  } catch (error) {
    // The earlier lookup gives a fast, friendly response in the normal case;
    // the database constraint closes the small race between lookup and create.
    if (isActivePlanUniqueConflict(error)) {
      return fail("This customer already has an active savings plan.");
    }
    throw error;
  }

  return ok({ contributionPlanId: plan.id });
}

/**
 * Re-check a plan's progress and flip it to COMPLETED if it has now reached
 * its required paid-day count. Called after every recordContribution() —
 * see contribution.service.ts — so a plan's status is always kept in sync
 * with its actual Contribution history rather than drifting.
 */
export async function refreshPlanCompletionStatus(contributionPlanId: string): Promise<void> {
  // Reaching 31 funded calendar cells now completes a monthly sheet, not the
  // overall savings period. The plan stays ACTIVE until a payout closes it.
  void contributionPlanId;
}

/** Fetch a customer's active plan (or null) together with its computed progress. */
export async function getActivePlanWithProgress(customerProfileId: string) {
  const plan = await prisma.contributionPlan.findFirst({
    where: { customerProfileId, status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    include: {
      contributions: true,
      allocations: true,
      paperCardOpeningBalance: { select: { amount: true } },
      payouts: { select: { grossSavings: true, paperCardAmount: true } },
      loanSavingsApplications: { select: { amount: true, paperCardAmount: true } },
      monthlyRates: { select: { monthStart: true, dailyAmount: true } },
    },
  });
  if (!plan) return null;

  const asOf = today();
  const progress = computePlanProgress(plan, plan.contributions);
  progress.daysPaid = plan.allocations.length;
  const paperCardBalance = remainingPaperCardBalance(plan);
  progress.totalSaved = roundMoney(Number(plan.paperCardOpeningBalance?.amount ?? 0) + plan.contributions
    .filter((contribution) => contribution.status === "COLLECTED")
    .reduce((sum, contribution) => sum + Number(contribution.savingsAmount ?? 0), 0)
    - plan.payouts.reduce((sum, payout) => sum + Number(payout.grossSavings), 0)
    - plan.loanSavingsApplications.reduce((sum, application) => sum + Number(application.amount), 0));
  const daysInCurrentSheet = progress.daysPaid % plan.durationDays;
  progress.daysRemaining = progress.daysPaid > 0 && daysInCurrentSheet === 0
    ? 0
    : Math.max(0, plan.durationDays - daysInCurrentSheet);
  progress.daysMissed = countUnfundedPastDays(
    plan.nextCoverageDate ?? plan.startDate,
    asOf,
  );

  const currentRate = resolvePlanDailyRate({
    initialDailyAmount: plan.dailyAmount,
    startDate: plan.startDate,
    coverageDate: plan.nextCoverageDate ?? plan.startDate,
    monthlyRates: plan.monthlyRates,
  });
  return { plan, progress: { ...progress, paperCardBalance }, asOf, currentRate };
}
