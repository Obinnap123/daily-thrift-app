/**
 * Agent > Contribution (Quick Pay) Receipt (printable).
 * ----------------------------------------------------------------------------
 * Same content as the Admin version, but scoped: an Agent may view a receipt
 * they collected or a receipt belonging to a customer currently assigned to
 * them. The server verifies that relationship; guessing a receipt number is
 * never enough to gain access.
 */
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { findContributionByReceiptNumber } from "@/server/repositories/contribution.repository";
import { DashboardHeader } from "@/components/layout/DashboardHeader";
import { ContributionReceiptCard } from "@/components/receipts/ContributionReceiptCard";
import { canAgentViewContributionReceipt } from "@/lib/contribution-receipt-access";

export default async function AgentContributionReceiptPage({
  params,
}: {
  params: Promise<{ receiptNumber: string }>;
}) {
  const user = await requireRole("AGENT");
  const { receiptNumber } = await params;

  const contribution = await findContributionByReceiptNumber(receiptNumber);
  if (!contribution || !canAgentViewContributionReceipt({
    agentId: user.id,
    collectedById: contribution.collectedBy.id,
    assignedAgentId: contribution.customerProfile.assignedAgentId,
  })) {
    notFound();
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="print:hidden">
        <DashboardHeader title="Agent Dashboard" />
      </div>
      <main className="flex-1 p-4 sm:p-6">
        <ContributionReceiptCard
          backHref="/agent"
          backLabel="Back to Dashboard"
          contribution={contribution}
        />
      </main>
    </div>
  );
}
