import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { ensureUserRecord, requireAuthenticatedActor } from './authz';
import { toolCategoryValidator, toolConditionValidator } from './schema';

/** Public unauthenticated feed: strictly returns name and category only (zero owner PII). */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query('tools')
      .withIndex('by_available', (q) => q.eq('available', true))
      .order('desc')
      .collect();

    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
    }));
  },
});

/** Authenticated board catalog, optionally filtered by category. */
export const listAllForBoard = query({
  args: {
    category: v.optional(toolCategoryValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireAuthenticatedActor(ctx);
    const tools = args.category
      ? await ctx.db
          .query('tools')
          .withIndex('by_category', (q) => q.eq('category', args.category!))
          .order('desc')
          .collect()
      : await ctx.db.query('tools').order('desc').collect();

    const users = await ctx.db.query('users').collect();
    const trustedByClerk = new Map(users.map((u) => [u.clerkId, u.trustedLender]));

    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      available: tool.available,
      ownerDisplayName: tool.ownerDisplayName,
      ownerTrusted: trustedByClerk.get(tool.ownerClerkId) ?? false,
      isOwner: tool.ownerClerkId === actor.clerkId,
      canDelete: tool.ownerClerkId === actor.clerkId || actor.role === 'admin',
      createdAt: tool.createdAt,
    }));
  },
});

/** Authenticated user's own listings. */
export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAuthenticatedActor(ctx);
    return ctx.db
      .query('tools')
      .withIndex('by_owner', (q) => q.eq('ownerClerkId', actor.clerkId))
      .order('desc')
      .collect();
  },
});

/** Creates a new neighborhood tool listing owned by the verified caller. */
export const createTool = mutation({
  args: {
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await ensureUserRecord(ctx);
    const name = args.name.trim();
    const description = args.description.trim();
    if (!name || name.length > 80) {
      throw new Error('Tool name must be 1-80 characters');
    }
    if (!description || description.length > 280) {
      throw new Error('Description must be 1-280 characters');
    }

    return ctx.db.insert('tools', {
      name,
      category: args.category,
      condition: args.condition,
      description,
      ownerClerkId: actor.clerkId,
      ownerDisplayName: actor.displayName,
      available: true,
      createdAt: Date.now(),
    });
  },
});

/** Edits a listing; strictly restricted to the owning user. */
export const updateTool = mutation({
  args: {
    toolId: v.id('tools'),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAuthenticatedActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error('Tool listing not found');
    }
    if (tool.ownerClerkId !== actor.clerkId) {
      throw new Error('Forbidden: only the tool owner can edit this listing');
    }

    const name = args.name.trim();
    const description = args.description.trim();
    if (!name || !description) {
      throw new Error('Name and description are required');
    }

    await ctx.db.patch(tool._id, {
      name,
      category: args.category,
      condition: args.condition,
      description,
    });
    return { ok: true };
  },
});

/** Deletes a listing; allowed for the tool owner OR an admin. */
export const deleteTool = mutation({
  args: {
    toolId: v.id('tools'),
  },
  handler: async (ctx, args) => {
    const actor = await requireAuthenticatedActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error('Tool listing not found');
    }
    if (tool.ownerClerkId !== actor.clerkId && actor.role !== 'admin') {
      throw new Error('Forbidden: only the listing owner or an admin can delete this tool');
    }

    const activeLoan = await ctx.db
      .query('loans')
      .withIndex('by_tool', (q) => q.eq('toolId', tool._id))
      .filter((q) => q.eq(q.field('status'), 'approved'))
      .first();
    if (activeLoan) {
      throw new Error('Cannot remove a tool while a borrow loan is currently active');
    }

    await ctx.db.delete(tool._id);
    return { ok: true };
  },
});
