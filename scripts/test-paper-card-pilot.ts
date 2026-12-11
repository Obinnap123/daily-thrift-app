/**
 * Integration rehearsal. Run only after applying migrations to a fresh,
 * disposable database named davchuks_paper_card_test on localhost.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { today } from "../src/lib/date";

async function main() {
  for (const candidate of [process.env.DATABASE_URL, process.env.DIRECT_URL ?? process.env.DATABASE_URL]) {
    const url = new URL(candidate ?? "");
    if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/davchuks_paper_card_test") {
      throw new Error("Use a disposable localhost database named davchuks_paper_card_test.");
    }
  }
  const { prisma } = await import("../src/lib/prisma");
  const { registerCustomer } = await import("../src/server/services/customer.service");
  const { recordQuickPay } = await import("../src/server/services/contribution.service");
  const { recordPayout } = await import("../src/server/services/payout.service");
  const { getActivePlanWithProgress } = await import("../src/server/services/contribution-plan.service");
  const { listPlansReadyForPayout } = await import("../src/server/repositories/contribution-plan.repository");
  const { getFinancialOverview, getAgentFinancialOverview } = await import("../src/server/repositories/financial.repository");
  const { getLoanEligibility } = await import("../src/server/services/loan.service");

  try {
    assert.equal(await prisma.user.count(), 0, "Start with a fresh migrated database.");
    const admin = await prisma.user.create({ data: { role: "ADMIN", name: "Test Admin", passwordHash: "unused" } });
    const agent = await prisma.user.create({ data: { role: "AGENT", name: "Test Agent", passwordHash: "unused", emailVerifiedAt: new Date() } });
    const adminAudit = { actorId: admin.id, actorRole: "ADMIN" as const, ipAddress: null, userAgent: null };
    const agentAudit = { ...adminAudit, actorId: agent.id, actorRole: "AGENT" as const };
    const base = { fullName: "Ada Test", phone: "08010000001", customerNumber: "PILOT-001", assignedAgentId: agent.id, password: "Temporary1", confirmPassword: "Temporary1" };
    const paperCard = { amount: 15_000, dailyAmount: 2_000, sourceReference: "Synthetic pilot row 1" };
    const denied = await registerCustomer({ ...base, paperCard }, agent.id, agentAudit);
    assert.equal(denied.success, false);
    const fresh = await registerCustomer({ ...base, fullName: "Fresh Test", phone: "08010000002", customerNumber: "PILOT-002" }, agent.id);
    assert.ok(fresh.success);
    assert.equal(await getActivePlanWithProgress(fresh.data.customerProfileId), null);
    const ada = await registerCustomer({ ...base, paperCard }, admin.id, adminAudit);
    assert.ok(ada.success);
    const id = ada.data.customerProfileId;
    const opening = await getActivePlanWithProgress(id);
    assert.ok(opening);
    assert.deepEqual([opening.progress.totalSaved, opening.progress.daysPaid], [15_000, 0]);
    assert.equal(await prisma.contribution.count(), 0);
    assert.equal((await getFinancialOverview()).lifetimeCollections, 0);
    assert.equal((await getFinancialOverview()).availableBalance, 15_000);
    assert.equal((await getLoanEligibility(id)).lifetimeContributions, 0);
    assert.equal((await listPlansReadyForPayout()).find((plan) => plan.id === opening.plan.id)?.paperCardBalance, 15_000);

    await prisma.businessSettings.update({ where: { id: "default" }, data: { minimumPayoutSlots: 2, commissionDays: 1 } });
    const basePayout = { contributionPlanId: opening.plan.id, payoutMethod: "CASH" as const, payoutDate: today() };
    const partialRequest = {
      ...basePayout, clientRequestId: randomUUID(), mode: "PARTIAL" as const, requestedMonths: [], requestedPaperCardAmount: 10_000,
      reviewedPayout: { paperCardAmount: 10_000, commissionAmount: 0, customerAmount: 10_000, remainingBalance: 5_000 },
    };
    const partial = await recordPayout(partialRequest, admin.id, adminAudit);
    assert.ok(partial.success, partial.success ? undefined : partial.message);
    assert.equal(partial.data.remainingBalance, 5_000);
    assert.deepEqual(await recordPayout(partialRequest, admin.id, adminAudit), partial);
    assert.equal(await prisma.payout.count(), 1);
    assert.equal((await getFinancialOverview()).availableBalance, 5_000);

    const payment = await recordQuickPay({ customerProfileId: id, amount: 6_000, paymentMethod: "CASH", clientRequestId: randomUUID(), confirmAdditionalPayment: false, monthlyRates: [] }, agent.id, false, agentAudit);
    assert.ok(payment.success, payment.success ? undefined : payment.message);
    const combined = await getActivePlanWithProgress(id);
    assert.deepEqual([combined?.progress.totalSaved, combined?.progress.daysPaid], [11_000, 3]);
    assert.equal((await getAgentFinancialOverview(agent.id)).customersSavingsBalance, 11_000);

    const fullRequest = { ...basePayout, clientRequestId: randomUUID(), mode: "FULL" as const, requestedMonths: [], reviewedPayout: { paperCardAmount: 5_000, commissionAmount: 2_000, customerAmount: 9_000, remainingBalance: 0 } };
    const stale = await recordPayout({ ...fullRequest, reviewedPayout: { ...fullRequest.reviewedPayout, customerAmount: 8_000 } }, admin.id, adminAudit);
    assert.equal(stale.success, false);
    assert.equal(await prisma.payout.count(), 1);
    const full = await recordPayout(fullRequest, admin.id, adminAudit);
    assert.ok(full.success, full.success ? undefined : full.message);
    const overview = await getFinancialOverview();
    assert.deepEqual([overview.availableBalance, overview.lifetimeCollections, overview.commissionEarned, overview.paidOutToday], [0, 6_000, 2_000, 19_000]);
    assert.equal((await getLoanEligibility(id)).lifetimeContributions, 6_000);
    assert.equal(await getActivePlanWithProgress(id), null);
    console.log("Passed: paper-card registration, regular registration, permission, payout replay, stale preview, collections, payout, commission, and loan eligibility.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
