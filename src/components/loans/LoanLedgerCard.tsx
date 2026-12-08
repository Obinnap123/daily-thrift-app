import Link from "next/link";
import { format } from "date-fns";
import { Card } from "@/components/ui/Card";
import { PrintButton } from "@/components/forms/PrintButton";

interface LoanLedgerCardProps {
  backHref: string;
  backLabel: string;
  contributionBasePath?: string;
  loan: {
    id: string;
    status: "REQUESTED" | "ACTIVE" | "REJECTED" | "PAID_OFF";
    requestedAmount: unknown;
    principalAmount: unknown | null;
    principalOutstanding: unknown;
    projectedPenaltyOutstanding: number;
    savingsApplied: unknown;
    dailyRepaymentAmount: unknown | null;
    repaymentCreditBalance: unknown;
    requestedAt: Date;
    approvedAt: Date | null;
    repaymentStartDate: Date | null;
    paidOffAt: Date | null;
    rejectedAt: Date | null;
    requestNote: string | null;
    reviewNote: string | null;
    disbursementMethod: "CASH" | "BANK_TRANSFER" | null;
    disbursementNote: string | null;
    customerProfile: {
      customerCode: string;
      customerNumber: string;
      user: { name: string; phone: string | null };
      assignedAgent: { name: string };
    };
    requestedBy: { name: string; role: string };
    approvedBy: { name: string } | null;
    repayments: Array<{
      id: string;
      principalAmount: unknown;
      penaltyAmount: unknown;
      principalRemaining: unknown;
      penaltyRemaining: unknown;
      createdAt: Date;
      contribution: {
        receiptNumber: string | null;
        amount: unknown;
        savingsAmount: unknown;
        collectionDate: Date;
        paymentMethod: "CASH" | "BANK_TRANSFER";
        collectedBy: { name: string };
      };
      allocations: Array<{ coverageDate: Date }>;
    }>;
    penalties: Array<{ id: string; penaltyDate: Date; amount: unknown }>;
    savingsApplications: Array<{
      id: string;
      amount: unknown;
      createdAt: Date;
      appliedBy: { name: string };
      months: Array<{ id: string; monthStart: Date; amount: unknown }>;
    }>;
  };
}

export function LoanLedgerCard({ backHref, backLabel, contributionBasePath, loan }: LoanLedgerCardProps) {
  const totalOutstanding = Number(loan.principalOutstanding) + loan.projectedPenaltyOutstanding;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href={backHref} className="text-sm font-medium text-brand hover:underline">&larr; {backLabel}</Link>
        <PrintButton />
      </div>

      <Card className="space-y-6">
        <header className="border-b border-dashed border-line pb-5 text-center">
          <p className="text-sm text-ink-muted">Davchuks Daily Thrift</p>
          <h1 className="text-xl font-bold text-ink">Customer Loan Ledger</h1>
          <p className="mt-1 font-mono text-xs text-ink-muted">Reference: {loan.id}</p>
        </header>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Summary label="Status" value={loan.status.replaceAll("_", " ")} />
          <Summary label="Loan amount" value={currency(loan.principalAmount ?? loan.requestedAmount)} />
          <Summary label="Principal left" value={currency(loan.principalOutstanding)} />
          <Summary label="Total outstanding" value={currency(totalOutstanding)} />
        </section>

        <section className="grid gap-5 border-t border-line pt-5 md:grid-cols-2">
          <Details title="Customer">
            <Row label="Name" value={loan.customerProfile.user.name} />
            <Row label="Customer code" value={loan.customerProfile.customerCode} />
            <Row label="Customer No." value={loan.customerProfile.customerNumber} />
            <Row label="Phone" value={loan.customerProfile.user.phone ?? "—"} />
            <Row label="Assigned agent" value={loan.customerProfile.assignedAgent.name} />
          </Details>
          <Details title="Loan terms and decision">
            <Row label="Requested" value={currency(loan.requestedAmount)} />
            <Row label="Requested by" value={`${loan.requestedBy.name} (${loan.requestedBy.role.replaceAll("_", " ")})`} />
            <Row label="Requested on" value={dateTime(loan.requestedAt)} />
            <Row label="Daily repayment" value={loan.dailyRepaymentAmount ? currency(loan.dailyRepaymentAmount) : "—"} />
            <Row label="Existing savings applied" value={currency(loan.savingsApplied)} />
            <Row label="Repayment credit" value={currency(loan.repaymentCreditBalance)} />
            <Row label="Approved by" value={loan.approvedBy?.name ?? "—"} />
            <Row label="Approved on" value={loan.approvedAt ? dateTime(loan.approvedAt) : "—"} />
            <Row label="Repayment starts" value={loan.repaymentStartDate ? dateOnly(loan.repaymentStartDate) : "—"} />
            <Row label="Disbursement" value={loan.disbursementMethod ? loan.disbursementMethod.replace("_", " ") : "—"} />
          </Details>
        </section>

        {(loan.requestNote || loan.reviewNote || loan.disbursementNote) && (
          <section className="border-t border-line pt-5">
            <h2 className="font-semibold text-ink">Notes</h2>
            <dl className="mt-3 space-y-2 text-sm">
              {loan.requestNote && <Row label="Request note" value={loan.requestNote} />}
              {loan.reviewNote && <Row label="Review note" value={loan.reviewNote} />}
              {loan.disbursementNote && <Row label="Disbursement note" value={loan.disbursementNote} />}
            </dl>
          </section>
        )}

        {loan.savingsApplications.length > 0 && (
          <section className="border-t border-line pt-5">
            <h2 className="font-semibold text-ink">Savings applied to this loan</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="text-ink-muted"><tr><Th>Date</Th><Th>Months used</Th><Th>Applied by</Th><Th right>Amount</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {loan.savingsApplications.map((application) => (
                    <tr key={application.id}>
                      <Td>{dateTime(application.createdAt)}</Td>
                      <Td>{application.months.map((month) => format(month.monthStart, "MMM yyyy")).join(", ")}</Td>
                      <Td>{application.appliedBy.name}</Td>
                      <Td right>{currency(application.amount)}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="border-t border-line pt-5">
          <h2 className="font-semibold text-ink">Repayment history</h2>
          {loan.repayments.length === 0 ? (
            <p className="mt-2 text-sm text-ink-muted">No repayment has been recorded yet.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="text-ink-muted"><tr><Th>Date</Th><Th>Receipt</Th><Th>Recorded by</Th><Th right>Paid</Th><Th right>Principal</Th><Th right>Penalty</Th><Th right>Savings</Th><Th right>Balance after</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {loan.repayments.map((repayment) => {
                    const remaining = Number(repayment.principalRemaining) + Number(repayment.penaltyRemaining);
                    const receipt = repayment.contribution.receiptNumber;
                    return (
                      <tr key={repayment.id}>
                        <Td>{dateOnly(repayment.contribution.collectionDate)}</Td>
                        <Td>{receipt && contributionBasePath ? <Link className="font-medium text-brand hover:underline print:text-ink" href={`${contributionBasePath}/${encodeURIComponent(receipt)}`}>{receipt}</Link> : receipt ?? "—"}</Td>
                        <Td>{repayment.contribution.collectedBy.name}</Td>
                        <Td right>{currency(repayment.contribution.amount)}</Td>
                        <Td right>{currency(repayment.principalAmount)}</Td>
                        <Td right>{currency(repayment.penaltyAmount)}</Td>
                        <Td right>{currency(repayment.contribution.savingsAmount)}</Td>
                        <Td right>{currency(remaining)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {loan.penalties.length > 0 && (
          <section className="border-t border-line pt-5">
            <h2 className="font-semibold text-ink">Recorded missed-day penalties</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {loan.penalties.map((penalty) => <li key={penalty.id} className="rounded-lg border border-line px-3 py-2 text-sm"><span className="text-ink-muted">{dateOnly(penalty.penaltyDate)}</span><strong className="float-right text-red-700">{currency(penalty.amount)}</strong></li>)}
            </ul>
          </section>
        )}

        <footer className="border-t border-dashed border-line pt-4 text-center text-xs text-ink-muted">
          This ledger records an externally disbursed loan and manually collected repayments. The application does not send or receive money.
        </footer>
      </Card>
    </div>
  );
}

function Details({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2 className="font-semibold text-ink">{title}</h2><dl className="mt-3 space-y-2 text-sm">{children}</dl></section>;
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-ink-muted">{label}</p><p className="mt-1 font-semibold tabular-nums text-ink">{value}</p></div>;
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-start justify-between gap-4"><dt className="text-ink-muted">{label}</dt><dd className="text-right font-medium text-ink">{value}</dd></div>;
}

function Th({ children, right = false }: { children: React.ReactNode; right?: boolean }) {
  return <th className={`border-b border-line px-2 py-2 font-medium ${right ? "text-right" : ""}`}>{children}</th>;
}

function Td({ children, right = false }: { children: React.ReactNode; right?: boolean }) {
  return <td className={`px-2 py-3 align-top ${right ? "text-right tabular-nums" : ""}`}>{children}</td>;
}

function currency(value: unknown) {
  return `₦${Number(value ?? 0).toLocaleString()}`;
}

function dateOnly(value: Date) {
  return format(value, "dd MMM yyyy");
}

function dateTime(value: Date) {
  return format(value, "dd MMM yyyy, h:mm a");
}
