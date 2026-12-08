import { requireRole } from "@/lib/session";
import { DashboardHeader } from "@/components/layout/DashboardHeader";
import { DashboardNav } from "@/components/layout/DashboardNav";
import { APP_NAVIGATION } from "@/components/layout/navigation";
import { LoanList } from "@/components/loans/LoanList";
import { listLoans } from "@/server/services/loan.service";
import { Pagination } from "@/components/ui/Pagination";
import { parsePageParam, totalPages } from "@/lib/pagination";

export default async function SuperAdminLoansPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireRole("SUPER_ADMIN");
  const params = await searchParams;
  const currentPage = parsePageParam(params.page);
  const result = await listLoans({ page: currentPage });
  return <div className="flex min-h-screen flex-col">
    <DashboardHeader title="Super Admin" />
    <DashboardNav links={APP_NAVIGATION.SUPER_ADMIN} />
    <main className="flex-1 space-y-5 p-4 sm:p-6">
      <div><h1 className="text-xl font-bold text-ink">Loan oversight</h1><p className="mt-1 text-sm text-ink-muted">Read-only company-wide view of requests, active loans, penalties, and completed loans.</p></div>
      <LoanList oversight loanBasePath="/super-admin/loans" loans={result.loans.map((loan) => ({
        id: loan.id, customerProfileId: loan.customerProfileId, customerName: loan.customerProfile.user.name,
        customerCode: loan.customerProfile.customerCode, agentName: loan.customerProfile.assignedAgent.name,
        status: loan.status, requestedAmount: Number(loan.requestedAmount), principalOutstanding: Number(loan.principalOutstanding),
        penaltyOutstanding: loan.projectedPenaltyOutstanding, requestedBy: loan.requestedBy.name, requestedAt: loan.requestedAt,
      }))} />
      <Pagination currentPage={currentPage} totalPages={totalPages(result.totalCount)} searchParams={params} basePath="/super-admin/loans" />
    </main>
  </div>;
}
