import { v } from 'convex/values';
import { internal } from './_generated/api';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server';
import { ensureUserRecord, requireAdminActor, requireAuthenticatedActor } from './authz';
import { dateRangesOverlap, isValidDateRange } from '../src/lib/domain';

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAuthenticatedActor(ctx);
    return ctx.db
      .query('loans')
      .withIndex('by_borrower', (q) => q.eq('borrowerClerkId', actor.clerkId))
      .order('desc')
      .collect();
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAuthenticatedActor(ctx);
    return ctx.db
      .query('loans')
      .withIndex('by_owner', (q) => q.eq('ownerClerkId', actor.clerkId))
      .order('desc')
      .collect();
  },
});

/** Admin-only: inspects all neighborhood loans across all members. */
export const listAllLoansAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminActor(ctx);
    return ctx.db.query('loans').order('desc').collect();
  },
});

/** Creates a borrow request and dispatches a signed n8n request notification. */
export const requestBorrow = mutation({
  args: {
    toolId: v.id('tools'),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await ensureUserRecord(ctx);
    if (!isValidDateRange(args.startDate, args.endDate)) {
      throw new Error('Invalid date range: use YYYY-MM-DD with startDate <= endDate');
    }

    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error('Tool not found');
    }
    if (tool.ownerClerkId === actor.clerkId) {
      throw new Error('Cannot request to borrow your own listed tool');
    }

    const existingLoans = await ctx.db
      .query('loans')
      .withIndex('by_tool', (q) => q.eq('toolId', tool._id))
      .collect();
    const conflict = existingLoans.some(
      (loan) =>
        loan.status === 'approved' &&
        dateRangesOverlap(loan.startDate, loan.endDate, args.startDate, args.endDate)
    );
    if (conflict) {
      throw new Error('Selected date range overlaps an already approved loan');
    }

    const now = Date.now();
    const loanId = await ctx.db.insert('loans', {
      toolId: tool._id,
      toolName: tool.name,
      ownerClerkId: tool.ownerClerkId,
      borrowerClerkId: actor.clerkId,
      borrowerDisplayName: actor.displayName,
      startDate: args.startDate,
      endDate: args.endDate,
      status: 'pending',
      lastAutomationSummary: 'Request notification queued',
      lastAutomationAt: now,
      createdAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8nActions.dispatchRequestNotification, {
      loanId,
      toolName: tool.name,
      status: 'pending',
      startDate: args.startDate,
      endDate: args.endDate,
      recipientRole: 'owner',
      eventType: 'loan.requested',
      idempotencyKey: `loan:${loanId}:pending:${now}`,
    });

    return loanId;
  },
});

/** Owner-only: approves or declines a pending request on their own tool. */
export const decideRequest = mutation({
  args: {
    loanId: v.id('loans'),
    decision: v.union(v.literal('approved'), v.literal('declined')),
  },
  handler: async (ctx, args) => {
    const actor = await requireAuthenticatedActor(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error('Loan request not found');
    }
    if (loan.ownerClerkId !== actor.clerkId) {
      throw new Error('Forbidden: only the tool owner can approve or decline requests');
    }
    if (loan.status !== 'pending') {
      throw new Error('Only pending requests can be approved or declined');
    }

    if (args.decision === 'approved') {
      const siblingLoans = await ctx.db
        .query('loans')
        .withIndex('by_tool', (q) => q.eq('toolId', loan.toolId))
        .collect();
      const conflict = siblingLoans.some(
        (other) =>
          other._id !== loan._id &&
          other.status === 'approved' &&
          dateRangesOverlap(other.startDate, other.endDate, loan.startDate, loan.endDate)
      );
      if (conflict) {
        throw new Error('Cannot approve: dates conflict with another approved loan');
      }
      await ctx.db.patch(loan.toolId, { available: false });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: args.decision,
      lastAutomationSummary: `Status notice queued (${args.decision})`,
      lastAutomationAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8nActions.dispatchRequestNotification, {
      loanId: loan._id,
      toolName: loan.toolName,
      status: args.decision,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientRole: 'borrower',
      eventType: `loan.${args.decision}`,
      idempotencyKey: `loan:${loan._id}:${args.decision}:${now}`,
    });

    return { ok: true };
  },
});

/** Owner or borrower: marks an approved loan as returned and re-opens availability. */
export const markReturned = mutation({
  args: {
    loanId: v.id('loans'),
  },
  handler: async (ctx, args) => {
    const actor = await requireAuthenticatedActor(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error('Loan not found');
    }
    if (loan.ownerClerkId !== actor.clerkId && loan.borrowerClerkId !== actor.clerkId) {
      throw new Error('Forbidden: only the borrower or tool owner can mark a loan returned');
    }
    if (loan.status !== 'approved') {
      throw new Error('Only approved loans can be marked returned');
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: 'returned',
      lastAutomationSummary: 'Return notice queued',
      lastAutomationAt: now,
    });

    const remainingActive = await ctx.db
      .query('loans')
      .withIndex('by_tool', (q) => q.eq('toolId', loan.toolId))
      .filter((q) => q.eq(q.field('status'), 'approved'))
      .first();
    if (!remainingActive) {
      await ctx.db.patch(loan.toolId, { available: true });
    }

    await ctx.scheduler.runAfter(0, internal.n8nActions.dispatchRequestNotification, {
      loanId: loan._id,
      toolName: loan.toolName,
      status: 'returned',
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientRole: 'owner',
      eventType: 'loan.returned',
      idempotencyKey: `loan:${loan._id}:returned:${now}`,
    });

    return { ok: true };
  },
});

/** Internal query used by signed n8n daily overdue cron HTTP endpoint. */
export const getOverdueLoansForAutomation = internalQuery({
  args: { todayUtc: v.string() },
  handler: async (ctx, args) => {
    const approved = await ctx.db
      .query('loans')
      .withIndex('by_status', (q) => q.eq('status', 'approved'))
      .collect();

    return approved
      .filter((loan) => loan.endDate < args.todayUtc)
      .map((loan) => ({
        loanId: loan._id,
        toolName: loan.toolName,
        endDate: loan.endDate,
        lastReminderKey: loan.lastReminderKey ?? null,
      }));
  },
});

/** Internal idempotent mutation called by n8n `mark-reminded` HTTP write-back. */
export const recordAutomationActivity = internalMutation({
  args: {
    loanId: v.id('loans'),
    idempotencyKey: v.string(),
    kind: v.union(
      v.literal('request_notification'),
      v.literal('overdue_reminder'),
      v.literal('webhook_error')
    ),
    summary: v.string(),
    sentAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('automationEvents')
      .withIndex('by_idempotency_key', (q) =>
        q.eq('idempotencyKey', args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { ok: true, duplicate: true };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error('Loan referenced by n8n callback was not found');
    }

    await ctx.db.insert('automationEvents', {
      loanId: args.loanId,
      idempotencyKey: args.idempotencyKey,
      kind: args.kind,
      summary: args.summary,
      createdAt: args.sentAt,
    });

    await ctx.db.patch(loan._id, {
      lastAutomationSummary: args.summary,
      lastAutomationAt: args.sentAt,
      ...(args.kind === 'overdue_reminder'
        ? { lastReminderKey: args.idempotencyKey }
        : {}),
    });

    return { ok: true, duplicate: false };
  },
});
