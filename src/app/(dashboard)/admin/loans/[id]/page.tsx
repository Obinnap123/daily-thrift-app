import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { DashboardHeader } from "@/components/layout/DashboardHeader";
import { LoanLedgerCard } from "@/components/loans/LoanLedgerCard";
import { getLoanLedger } from "@/server/services/loan.service";

export default async function AdminLoanLedgerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const loan = await getLoanLedger(id);
  if (!loan) notFound();

  return <div className="flex min-h-screen flex-col">
    <div className="print:hidden"><DashboardHeader title="Admin Dashboard" /></div>
    <main className="flex-1 p-4 sm:p-6">
      <LoanLedgerCard loan={loan} backHref="/admin/loans" backLabel="Back to loans" contributionBasePath="/admin/contributions" />
    </main>
  </div>;
}
