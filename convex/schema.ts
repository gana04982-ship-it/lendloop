import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const toolCategoryValidator = v.union(
  v.literal('power tools'),
  v.literal('garden'),
  v.literal('kitchen'),
  v.literal('camping'),
  v.literal('automotive'),
  v.literal('other')
);

export const toolConditionValidator = v.union(
  v.literal('like new'),
  v.literal('good'),
  v.literal('fair'),
  v.literal('well-used')
);

export const loanStatusValidator = v.union(
  v.literal('pending'),
  v.literal('approved'),
  v.literal('declined'),
  v.literal('returned')
);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    displayName: v.string(),
    role: v.union(v.literal('admin'), v.literal('user')),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  }).index('by_clerk_id', ['clerkId']),

  tools: defineTable({
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
    ownerClerkId: v.string(),
    ownerDisplayName: v.string(),
    available: v.boolean(),
    createdAt: v.number(),
  })
    .index('by_category', ['category'])
    .index('by_owner', ['ownerClerkId'])
    .index('by_available', ['available']),

  loans: defineTable({
    toolId: v.id('tools'),
    toolName: v.string(),
    ownerClerkId: v.string(),
    borrowerClerkId: v.string(),
    borrowerDisplayName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    lastAutomationSummary: v.optional(v.string()),
    lastAutomationAt: v.optional(v.number()),
    lastReminderKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_tool', ['toolId'])
    .index('by_owner', ['ownerClerkId'])
    .index('by_borrower', ['borrowerClerkId'])
    .index('by_status', ['status']),

  automationEvents: defineTable({
    loanId: v.id('loans'),
    idempotencyKey: v.string(),
    kind: v.union(
      v.literal('request_notification'),
      v.literal('overdue_reminder'),
      v.literal('webhook_error')
    ),
    summary: v.string(),
    createdAt: v.number(),
  })
    .index('by_idempotency_key', ['idempotencyKey'])
    .index('by_loan', ['loanId']),
});
