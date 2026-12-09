export const LOAN_ELIGIBILITY_CONTRIBUTIONS = 150_000;
export const MISSED_LOAN_PAYMENT_PENALTY = 100;

export function splitPaymentForLoan(input: {
  paymentAmount: number;
  principalOutstanding: number;
  penaltyOutstanding: number;
}) {
  const payment = money(input.paymentAmount);
  const principalAmount = Math.min(payment, money(input.principalOutstanding));
  const afterPrincipal = money(payment - principalAmount);
  const penaltyAmount = Math.min(afterPrincipal, money(input.penaltyOutstanding));
  const savingsAmount = money(afterPrincipal - penaltyAmount);

  return {
    principalAmount,
    penaltyAmount,
    loanRepaymentAmount: money(principalAmount + penaltyAmount),
    savingsAmount,
    principalRemaining: money(input.principalOutstanding - principalAmount),
    penaltyRemaining: money(input.penaltyOutstanding - penaltyAmount),
  };
}

export function allocateLoanRepaymentDays(input: {
  creditBalance: number;
  principalPayment: number;
  dailyRepaymentAmount: number;
}) {
  const daily = money(input.dailyRepaymentAmount);
  if (daily <= 0) throw new Error("Daily repayment amount must be greater than zero.");

  let available = money(input.creditBalance + input.principalPayment);
  let fundedDays = 0;
  while (available >= daily && fundedDays < 3_660) {
    fundedDays += 1;
    available = money(available - daily);
  }
  return { fundedDays, creditBalance: available };
}

export function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
