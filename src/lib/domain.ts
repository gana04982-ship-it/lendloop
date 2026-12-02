export const TOOL_CATEGORIES = [
  'power tools',
  'garden',
  'kitchen',
  'camping',
  'automotive',
  'other',
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CONDITIONS = [
  'like new',
  'good',
  'fair',
  'well-used',
] as const;

export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export type UserRole = 'admin' | 'user';
export type LoanStatus = 'pending' | 'approved' | 'declined' | 'returned';

export interface PublicToolSummary {
  id: string;
  name: string;
  category: ToolCategory;
  available: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates YYYY-MM-DD ordering so startDate <= endDate. */
export function isValidDateRange(startDate: string, endDate: string): boolean {
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    return false;
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end) && start <= end;
}

/** True when two inclusive [start, end] ISO date intervals intersect. */
export function dateRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  return startA <= endB && startB <= endA;
}

/** Projects a tool record down to strictly non-PII public fields for unauthenticated display. */
export function projectPublicTool(tool: {
  id: string;
  name: string;
  category: ToolCategory;
  available: boolean;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  description?: string;
}): PublicToolSummary {
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    available: tool.available,
  };
}

/** Minimizes webhook payloads so n8n only receives loan workflow metadata, never emails or secrets. */
export function minimizeLoanWebhookPayload(input: {
  loanId: string;
  toolName: string;
  status: LoanStatus;
  startDate: string;
  endDate: string;
  recipientRole: 'owner' | 'borrower';
  eventType: string;
  idempotencyKey: string;
}) {
  return {
    loanId: input.loanId,
    toolName: input.toolName,
    status: input.status,
    startDate: input.startDate,
    endDate: input.endDate,
    recipientRole: input.recipientRole,
    eventType: input.eventType,
    idempotencyKey: input.idempotencyKey,
  };
}

/** Authorizes tool mutation ownership on the server (admin or owning user only). */
export function canManageToolListing(
  actor: { userId: string; role: UserRole },
  toolOwnerId: string,
  action: 'edit' | 'delete'
): boolean {
  if (actor.role === 'admin' && action === 'delete') {
    return true;
  }
  return actor.userId === toolOwnerId;
}

/** Authorizes loan status transitions cleanly between borrower and tool owner. */
export function canTransitionLoan(
  actorUserId: string,
  loan: { ownerId: string; borrowerId: string; status: LoanStatus },
  nextStatus: 'approved' | 'declined' | 'returned'
): boolean {
  if (nextStatus === 'approved' || nextStatus === 'declined') {
    return actorUserId === loan.ownerId && loan.status === 'pending';
  }
  return (
    loan.status === 'approved' &&
    (actorUserId === loan.ownerId || actorUserId === loan.borrowerId)
  );
}
