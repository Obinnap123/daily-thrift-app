import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { DashboardHeader } from "@/components/layout/DashboardHeader";
import { LoanLedgerCard } from "@/components/loans/LoanLedgerCard";
import { getLoanLedger } from "@/server/services/loan.service";

export default async function AgentLoanLedgerPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole("AGENT");
  const { id } = await params;
  const loan = await getLoanLedger(id);
  if (!loan || loan.customerProfile.assignedAgent.id !== actor.id) notFound();

  return <div className="flex min-h-screen flex-col">
    <div className="print:hidden"><DashboardHeader title="Agent Dashboard" /></div>
    <main className="flex-1 p-4 sm:p-6">
      <LoanLedgerCard loan={loan} backHref="/agent/loans" backLabel="Back to loans" contributionBasePath="/agent/contributions" />
    </main>
  </div>;
}
