import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { ensureUserRecord, requireAdminActor, requireAuthenticatedActor } from './authz';

/** Syncs the authenticated Clerk user on login and returns safe role/trust metadata. */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await ensureUserRecord(ctx);
    return {
      clerkId: actor.clerkId,
      displayName: actor.displayName,
      role: actor.role,
      trustedLender: actor.trustedLender,
    };
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }
    const actor = await requireAuthenticatedActor(ctx);
    return {
      clerkId: actor.clerkId,
      displayName: actor.displayName,
      role: actor.role,
      trustedLender: actor.trustedLender,
    };
  },
});

/** Admin-only: lists neighbor profiles so admins can mark Trusted Lenders. */
export const listNeighborsForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminActor(ctx);
    const users = await ctx.db.query('users').collect();
    return users.map((u) => ({
      _id: u._id,
      clerkId: u.clerkId,
      displayName: u.displayName,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

/** Admin-only: toggles Trusted Lender status for a community member. */
export const setTrustedLender = mutation({
  args: {
    targetClerkId: v.string(),
    trustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdminActor(ctx);
    const target = await ctx.db
      .query('users')
      .withIndex('by_clerk_id', (q) => q.eq('clerkId', args.targetClerkId))
      .unique();
    if (!target) {
      throw new Error('Neighbor profile not found');
    }
    await ctx.db.patch(target._id, { trustedLender: args.trustedLender });
    return { ok: true, trustedLender: args.trustedLender };
  },
});
