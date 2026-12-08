import { z } from "zod";

const amount = z.coerce.number({ message: "Enter a valid amount" })
  .positive("Amount must be greater than zero")
  .max(100_000_000, "Amount is too large");

export const requestLoanSchema = z.object({
  customerProfileId: z.string().min(1),
  amount,
  note: z.string().trim().max(500, "Note is too long").optional().or(z.literal("")),
});

export const grantLoanSchema = z.object({
  customerProfileId: z.string().min(1),
  requestId: z.string().optional(),
  amount,
  savingsToApply: z.coerce.number().min(0).max(100_000_000),
  dailyRepaymentAmount: amount,
  disbursementMethod: z.enum(["CASH", "BANK_TRANSFER"]),
  disbursementDate: z.coerce.date({ message: "Select a valid date" }),
  note: z.string().trim().max(500, "Note is too long").optional().or(z.literal("")),
  confirmSavingsApplication: z.boolean().default(false),
  confirmDisbursement: z.boolean().refine((value) => value, "Confirm that the customer received the loan money"),
});

export const rejectLoanSchema = z.object({
  loanId: z.string().min(1),
  reason: z.string().trim().min(3, "Give a short reason").max(500, "Reason is too long"),
});

export type RequestLoanInput = z.infer<typeof requestLoanSchema>;
export type GrantLoanInput = z.infer<typeof grantLoanSchema>;
export type RejectLoanInput = z.infer<typeof rejectLoanSchema>;
