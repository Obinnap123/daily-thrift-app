"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { format } from "date-fns";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { LoanStatusSummary, type LoanStatusSnapshot } from "@/components/loans/LoanStatusSummary";
import { grantLoanAction, rejectLoanAction, requestLoanAction } from "@/server/actions/loan.actions";

function LoanSubmitButton({ children, pendingLabel, variant }: {
  children: React.ReactNode;
  pendingLabel: string;
  variant?: "primary" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} isLoading={pending}>
      {pending ? pendingLabel : children}
    </Button>
  );
}

export function CustomerLoanPanel(props: {
  customerProfileId: string;
  isAdmin: boolean;
  eligible: boolean;
  lifetimeContributions: number;
  minimumContributions: number;
  availableSavings: number;
  openLoan: LoanStatusSnapshot | null;
  latestRejectedLoan?: {
    id: string;
    requestedAmount: number;
    rejectedAt: string | null;
    reviewNote: string | null;
  } | null;
}) {
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [directGrantForRejectedLoanId, setDirectGrantForRejectedLoanId] = useState<string | null>(null);

  async function submitRequest(formData: FormData) {
    setFeedback(null);
    try {
      const result = await requestLoanAction({
        customerProfileId: props.customerProfileId,
        amount: Number(formData.get("amount")),
        note: String(formData.get("note") ?? ""),
      });
      setFeedback(result.success
        ? { tone: "success", text: "Loan request sent to the Admin." }
        : { tone: "error", text: result.message });
    } catch {
      setFeedback({ tone: "error", text: "The loan request could not be sent. Please try again." });
    }
  }

  async function submitGrant(formData: FormData) {
    setFeedback(null);
    try {
      const result = await grantLoanAction({
        customerProfileId: props.customerProfileId,
        requestId: props.openLoan?.status === "REQUESTED" ? props.openLoan.id : undefined,
        amount: Number(formData.get("amount")),
        savingsToApply: Number(formData.get("savingsToApply") ?? 0),
        dailyRepaymentAmount: Number(formData.get("dailyRepaymentAmount")),
        disbursementMethod: String(formData.get("disbursementMethod")) as "CASH" | "BANK_TRANSFER",
        disbursementDate: new Date(`${String(formData.get("disbursementDate"))}T00:00:00.000Z`),
        note: String(formData.get("note") ?? ""),
        confirmSavingsApplication: formData.get("confirmSavingsApplication") === "on",
        confirmDisbursement: formData.get("confirmDisbursement") === "on",
      });
      setFeedback(result.success
        ? { tone: "success", text: "Loan granted. Repayment starts the next day." }
        : { tone: "error", text: result.message });
    } catch {
      setFeedback({ tone: "error", text: "The loan could not be granted. Your records have not been changed. Please try again." });
    }
  }

  async function rejectRequest(formData: FormData) {
    if (!props.openLoan) return;
    setFeedback(null);
    try {
      const result = await rejectLoanAction({ loanId: props.openLoan.id, reason: String(formData.get("reason") ?? "") });
      setFeedback(result.success
        ? { tone: "success", text: "Loan request rejected." }
        : { tone: "error", text: result.message });
    } catch {
      setFeedback({ tone: "error", text: "The request could not be rejected. Please try again." });
    }
  }

  if (props.openLoan?.status === "ACTIVE") {
    return <LoanStatusSummary loan={props.openLoan} />;
  }

  const requestAmount = props.openLoan?.requestedAmount ?? "";
  return (
    <section className="space-y-4" aria-labelledby="loan-heading">
      <div>
        <h3 id="loan-heading" className="font-semibold text-ink">Customer loan</h3>
        <p className="mt-1 text-sm text-ink-muted">
          Lifetime successful contributions: ₦{props.lifetimeContributions.toLocaleString()} of ₦{props.minimumContributions.toLocaleString()} required.
        </p>
      </div>

      {props.openLoan?.status === "REQUESTED" && !props.isAdmin && (
        <p className="rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-900">This request is waiting for Admin review.</p>
      )}

      {!props.openLoan && !props.eligible && (
        <p className="rounded-lg bg-surface-muted px-3 py-3 text-sm text-ink-muted">
          This customer is not yet eligible. Successful collected payments count toward the ₦{props.minimumContributions.toLocaleString()} requirement.
        </p>
      )}

      {!props.isAdmin && props.eligible && !props.openLoan && (
        <form action={submitRequest} className="space-y-3">
          <Input name="amount" label="Loan amount requested" type="number" min="1" step="0.01" required />
          <Input name="note" label="Reason or note (optional)" maxLength={500} />
          <LoanSubmitButton pendingLabel="Sending request…">Send loan request</LoanSubmitButton>
        </form>
      )}

      {props.isAdmin && !props.openLoan && props.latestRejectedLoan && directGrantForRejectedLoanId !== props.latestRejectedLoan.id && (
        <div className="space-y-3 rounded-xl border border-line bg-surface-muted p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-medium text-ink">Latest loan request rejected</h4>
              <p className="mt-1 text-sm text-ink-muted">
                ₦{props.latestRejectedLoan.requestedAmount.toLocaleString()} request
                {props.latestRejectedLoan.rejectedAt
                  ? ` · ${new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(props.latestRejectedLoan.rejectedAt))}`
                  : ""}
              </p>
            </div>
            <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">Rejected</span>
          </div>
          {props.latestRejectedLoan.reviewNote && (
            <p className="text-sm text-ink">Reason: {props.latestRejectedLoan.reviewNote}</p>
          )}
          {props.eligible && (
            <div>
              <Button type="button" variant="secondary" onClick={() => setDirectGrantForRejectedLoanId(props.latestRejectedLoan!.id)}>
                Start a new direct loan
              </Button>
              <p className="mt-2 text-xs text-ink-muted">This creates a separate loan; it does not reopen the rejected request.</p>
            </div>
          )}
        </div>
      )}

      {props.isAdmin && (props.openLoan?.status === "REQUESTED" || (props.eligible && (!props.latestRejectedLoan || directGrantForRejectedLoanId === props.latestRejectedLoan.id))) && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form action={submitGrant} className="space-y-3 rounded-xl border border-line p-4">
            <h4 className="font-medium text-ink">{props.openLoan ? "Review and grant loan" : "Grant loan directly"}</h4>
            <Input name="amount" label="Loan amount" type="number" min="1" step="0.01" required defaultValue={requestAmount} />
            <Input name="dailyRepaymentAmount" label="Daily repayment amount" type="number" min="1" step="0.01" required />
            <Input name="savingsToApply" label={`Savings to apply (up to ₦${props.availableSavings.toLocaleString()})`} type="number" min="0" max={props.availableSavings} step="0.01" defaultValue="0" required />
            <label className="flex items-start gap-2 text-sm text-ink">
              <input name="confirmSavingsApplication" type="checkbox" className="mt-1 h-5 w-5 rounded border-line-strong text-brand" />
              <span>I confirm the entered savings amount should reduce this loan. Entering ₦0 does not use savings.</span>
            </label>
            <Select name="disbursementMethod" label="How the loan was handed over" defaultValue="CASH">
              <option value="CASH">Cash</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
            </Select>
            <Input name="disbursementDate" label="Date money was handed over" type="date" required defaultValue={format(new Date(), "yyyy-MM-dd")} />
            <Input name="note" label="Disbursement note (optional)" maxLength={500} />
            <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              <input name="confirmDisbursement" type="checkbox" required className="mt-1 h-5 w-5 rounded border-line-strong text-brand" />
              <span>I confirm the cash was handed over or the bank transfer was completed. This system records the loan; it does not send money.</span>
            </label>
            <LoanSubmitButton pendingLabel="Granting loan…">Grant loan and start repayment</LoanSubmitButton>
          </form>
          {props.openLoan?.status === "REQUESTED" && (
            <form action={rejectRequest} className="space-y-3 rounded-xl border border-line p-4">
              <h4 className="font-medium text-ink">Reject request</h4>
              <Input name="reason" label="Reason" minLength={3} maxLength={500} required />
              <LoanSubmitButton pendingLabel="Rejecting request…" variant="secondary">Reject loan request</LoanSubmitButton>
            </form>
          )}
        </div>
      )}

      {feedback && (
        <p
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`rounded-lg px-3 py-2 text-sm ${feedback.tone === "error" ? "bg-red-50 text-red-900" : "bg-emerald-50 text-emerald-900"}`}
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}
