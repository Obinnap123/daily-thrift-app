import { calculatePayout, type PayoutMonthOption, type RequestedMonthPayout } from "./payout-selection";

export const roundMoney = (value: number) => Math.round(value * 100) / 100;

export function remainingPaperCardBalance(input: {
  paperCardOpeningBalance: { amount: unknown } | null;
  payouts: { paperCardAmount: unknown }[];
  loanSavingsApplications: { paperCardAmount: unknown }[];
}) {
  return roundMoney(Number(input.paperCardOpeningBalance?.amount ?? 0)
    - [...input.payouts, ...input.loanSavingsApplications].reduce((sum, row) => sum + Number(row.paperCardAmount), 0));
}

export function appPayoutMaximum(month: PayoutMonthOption, commissionDays: number) {
  return roundMoney(month.grossSavings - (month.commissionCharged ? 0 : month.dailyAmount * commissionDays));
}

export function planSavingsPayout(input: {
  months: PayoutMonthOption[];
  fundedDays: number;
  minimumPayoutSlots: number;
  commissionDays: number;
  paperCardBalance: number;
  mode: "FULL" | "PARTIAL";
  requestedMonths: RequestedMonthPayout[];
  requestedPaperCardAmount: number;
}) {
  const { months, fundedDays, minimumPayoutSlots, commissionDays, paperCardBalance, mode, requestedMonths } = input;
  const paperCardAmount = mode === "FULL" ? paperCardBalance : input.requestedPaperCardAmount;
  const usesAppSavings = mode === "FULL" ? months.length > 0 : requestedMonths.length > 0;
  const app = calculatePayout({ months, mode, requestedMonths, commissionDays });
  const grossSavings = roundMoney(paperCardAmount + app.grossSavings);
  const customerAmount = roundMoney(paperCardAmount + app.customerAmount);
  const remainingBalance = roundMoney(paperCardBalance - paperCardAmount + app.remainingBalance);
  let error: string | null = null;
  if (!Number.isFinite(paperCardAmount) || paperCardAmount < 0 || paperCardAmount > paperCardBalance) {
    error = "The paper-card balance has changed. Check the remaining balance and try again.";
  } else if (usesAppSavings && paperCardAmount !== paperCardBalance) {
    error = "Use the remaining paper-card balance before withdrawing app savings.";
  } else if (usesAppSavings && fundedDays < minimumPayoutSlots) {
    error = `App savings need at least ${minimumPayoutSlots} fully funded days before payout.`;
  } else if (mode === "PARTIAL" && (app.breakdown.length !== requestedMonths.length
    || new Set(requestedMonths.map((row) => row.month)).size !== requestedMonths.length)) {
    error = "One or more selected months are unavailable. Choose each month once.";
  } else if (app.breakdown.some((month) => !Number.isFinite(month.customerAmount)
    || month.customerAmount <= 0 || month.customerAmount > month.maxCustomerAmount || month.remainingBalance < 0)) {
    error = "Check each month's payout amount and commission. The customer must receive a positive amount from each selected month.";
  } else if (customerAmount <= 0) {
    error = "Enter a payout amount or select savings to pay out.";
  } else if (mode === "PARTIAL" && remainingBalance <= 0) {
    error = "This would pay out all remaining savings. Choose Full payout to close the period.";
  }
  return { ...app, commissionAmount: roundMoney(app.commissionAmount), paperCardAmount, grossSavings, customerAmount, remainingBalance, error };
}
