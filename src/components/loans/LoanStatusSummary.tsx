export interface LoanStatusSnapshot {
  id: string;
  status: "REQUESTED" | "ACTIVE";
  requestedAmount: number;
  principalOutstanding: number;
  penaltyOutstanding: number;
  savingsApplied: number;
  dailyRepaymentAmount: number | null;
  fundedDates: string[];
  penaltyDates: string[];
}

export function LoanStatusSummary({ loan }: { loan: LoanStatusSnapshot }) {
  if (loan.status === "REQUESTED") {
    return (
      <section className="space-y-2" aria-labelledby="loan-status-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="loan-status-heading" className="font-semibold text-ink">Loan request</h3>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Waiting for Admin review</span>
        </div>
        <p className="text-sm text-ink-muted">
          A loan of ₦{loan.requestedAmount.toLocaleString()} has been requested. No loan repayment will begin unless an Admin approves it and confirms that the money was handed over.
        </p>
      </section>
    );
  }

  const outstanding = loan.principalOutstanding + loan.penaltyOutstanding;
  return (
    <section className="space-y-3" aria-labelledby="loan-status-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="loan-status-heading" className="font-semibold text-ink">Active loan</h3>
        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800">Repayment in progress</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Metric label="Loan granted" value={loan.requestedAmount} />
        <Metric label="Principal left" value={loan.principalOutstanding} />
        <Metric label="Missed-day penalties" value={loan.penaltyOutstanding} />
        <Metric label="Total outstanding" value={outstanding} />
      </dl>
      {loan.savingsApplied > 0 && (
        <p className="text-sm text-ink-muted">₦{loan.savingsApplied.toLocaleString()} of existing savings was applied when this loan was granted.</p>
      )}
      <p className="text-sm text-ink-muted">
        Every payment services this loan first. The agreed repayment is ₦{loan.dailyRepaymentAmount?.toLocaleString()}/day.
      </p>
      <div>
        <p className="mb-2 text-xs text-ink-muted">
          <span className="font-semibold text-blue-700">Blue ✓</span> loan repayment day · <span className="font-semibold text-red-700">Red !</span> missed day charged ₦100
        </p>
        <div className="flex flex-wrap gap-1" aria-label="Loan repayment day history">
          {loan.fundedDates.slice(-31).map((date) => (
            <span key={`funded-${date}`} title={`${date} — loan repayment funded`} className="flex h-8 min-w-8 items-center justify-center rounded bg-blue-600 px-1 text-xs font-semibold text-white" aria-label={`${date}: loan repayment funded`}>✓</span>
          ))}
          {loan.penaltyDates.slice(-31).map((date) => (
            <span key={`penalty-${date}`} title={`${date} — missed loan repayment, ₦100 penalty`} className="flex h-8 min-w-8 items-center justify-center rounded bg-red-100 px-1 text-xs font-semibold text-red-800" aria-label={`${date}: missed loan repayment, 100 naira penalty`}>!</span>
          ))}
          {loan.fundedDates.length === 0 && loan.penaltyDates.length === 0 && (
            <span className="text-sm text-ink-muted">Repayment starts on the day after the loan was granted.</span>
          )}
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div><dt className="text-ink-muted">{label}</dt><dd className="mt-1 font-semibold tabular-nums text-ink">₦{value.toLocaleString()}</dd></div>;
}
