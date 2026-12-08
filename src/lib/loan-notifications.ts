export function buildLoanRequestAdminNotification(input: {
  customerName: string;
  customerCode: string;
  amount: number;
  customerProfileId: string;
}) {
  return {
    title: "Loan request awaiting review",
    message: `${input.customerName} (${input.customerCode}) requested a ₦${input.amount.toLocaleString()} loan.`,
    href: `/admin/customers/${input.customerProfileId}`,
  };
}

export function buildLoanDecisionNotification(input: {
  decision: "APPROVED" | "REJECTED";
  customerName: string;
  amount: number;
  loanId: string;
}) {
  const approved = input.decision === "APPROVED";
  return {
    title: approved ? "Loan request approved" : "Loan request rejected",
    message: `${input.customerName}'s ₦${input.amount.toLocaleString()} loan request was ${approved ? "approved" : "rejected"}.`,
    href: `/agent/loans/${input.loanId}`,
  };
}
