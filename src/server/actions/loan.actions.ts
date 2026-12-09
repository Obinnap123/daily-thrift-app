"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { fail } from "@/lib/action-result";
import { findCustomerProfileWithUserId } from "@/server/repositories/customer.repository";
import { getAuditRequestContext } from "@/server/services/audit.service";
import { grantLoan, rejectLoan, requestLoan } from "@/server/services/loan.service";
import type { GrantLoanInput, RejectLoanInput, RequestLoanInput } from "@/validations/loan";

function refreshLoans(customerProfileId?: string) {
  revalidatePath("/admin/loans");
  revalidatePath("/agent/loans");
  revalidatePath("/super-admin/loans");
  revalidatePath("/admin/payouts");
  if (customerProfileId) {
    revalidatePath(`/admin/customers/${customerProfileId}`);
    revalidatePath(`/agent/customers/${customerProfileId}`);
  }
  revalidatePath("/customer");
}

export async function requestLoanAction(input: RequestLoanInput) {
  const actor = await requireRole("AGENT");
  const customer = await findCustomerProfileWithUserId(input.customerProfileId);
  if (!customer || customer.assignedAgentId !== actor.id) {
    return fail("You can only request loans for customers assigned to you.");
  }
  const context = await getAuditRequestContext();
  const result = await requestLoan(input, actor.id, { actorId: actor.id, actorRole: actor.role, ...context });
  if (result.success) refreshLoans(input.customerProfileId);
  return result;
}

export async function grantLoanAction(input: GrantLoanInput) {
  const actor = await requireRole("ADMIN");
  const context = await getAuditRequestContext();
  const result = await grantLoan(input, actor.id, { actorId: actor.id, actorRole: actor.role, ...context });
  if (result.success) refreshLoans(input.customerProfileId);
  return result;
}

export async function rejectLoanAction(input: RejectLoanInput) {
  const actor = await requireRole("ADMIN");
  const context = await getAuditRequestContext();
  const result = await rejectLoan(input, actor.id, { actorId: actor.id, actorRole: actor.role, ...context });
  if (result.success) refreshLoans(result.data.customerProfileId);
  return result;
}
