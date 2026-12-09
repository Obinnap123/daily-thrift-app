export function canAgentViewContributionReceipt(input: {
  agentId: string;
  collectedById: string;
  assignedAgentId: string;
}) {
  return input.collectedById === input.agentId || input.assignedAgentId === input.agentId;
}
