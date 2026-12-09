import Link from "next/link";
import { Card } from "@/components/ui/Card";

export interface LoanListItem {
  id: string;
  customerProfileId: string;
  customerName: string;
  customerCode: string;
  agentName: string;
  status: "REQUESTED" | "ACTIVE" | "REJECTED" | "PAID_OFF";
  requestedAmount: number;
  principalOutstanding: number;
  penaltyOutstanding: number;
  requestedBy: string;
  requestedAt: Date;
}

export function LoanList({ loans, customerBasePath, loanBasePath, oversight = false }: {
  loans: LoanListItem[];
  customerBasePath?: string;
  loanBasePath: string;
  oversight?: boolean;
}) {
  if (loans.length === 0) {
    return <Card><p className="text-sm text-ink-muted">No loan records yet.</p></Card>;
  }
  return (
    <div className="space-y-3">
      {loans.map((loan) => {
        const outstanding = loan.principalOutstanding + loan.penaltyOutstanding;
        return (
          <Card key={loan.id} className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="font-semibold text-ink">{loan.customerName}</h2>
                <p className="text-sm text-ink-muted">{loan.customerCode} · Agent: {loan.agentName}</p>
              </div>
              <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${loan.status === "ACTIVE" ? "bg-blue-100 text-blue-800" : loan.status === "REQUESTED" ? "bg-amber-100 text-amber-900" : loan.status === "PAID_OFF" ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-gray-700"}`}>
                {loan.status.replace("_", " ")}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Metric label="Requested" value={loan.requestedAmount} />
              <Metric label="Principal left" value={loan.principalOutstanding} />
              <Metric label="Penalties" value={loan.penaltyOutstanding} />
              <Metric label="Total outstanding" value={outstanding} />
            </dl>
            <p className="text-xs text-ink-muted">Requested by {loan.requestedBy} on {loan.requestedAt.toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "2-digit", month: "short", year: "numeric" })}</p>
            <div className="flex flex-wrap gap-4 print:hidden">
              <Link href={`${loanBasePath}/${loan.id}`} className="inline-flex min-h-11 items-center font-medium text-brand hover:underline">View printable loan ledger</Link>
              {customerBasePath && !oversight && loan.status === "REQUESTED" && (
                <Link href={`${customerBasePath}/${loan.customerProfileId}`} className="inline-flex min-h-11 items-center font-medium text-brand hover:underline">Review on customer profile</Link>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div><dt className="text-ink-muted">{label}</dt><dd className="mt-1 font-semibold tabular-nums text-ink">₦{value.toLocaleString()}</dd></div>;
}
