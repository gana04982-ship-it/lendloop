import type { Doc } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';

export interface AuthenticatedActor {
  clerkId: string;
  displayName: string;
  role: 'admin' | 'user';
  trustedLender: boolean;
  userDoc: Doc<'users'> | null;
}

/** Derives the acting neighbor exclusively from the verified Clerk JWT identity. */
export async function requireAuthenticatedActor(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedActor> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error('Unauthorized: sign in to access LendLoop actions');
  }

  const userDoc = await ctx.db
    .query('users')
    .withIndex('by_clerk_id', (q) => q.eq('clerkId', identity.subject))
    .unique();

  const claimRole =
    (identity as Record<string, unknown>).role === 'admin' ? 'admin' : 'user';
  const role: 'admin' | 'user' = userDoc?.role ?? claimRole;

  const displayName =
    userDoc?.displayName ??
    identity.givenName ??
    identity.nickname ??
    identity.name ??
    'Neighbor';

  return {
    clerkId: identity.subject,
    displayName,
    role,
    trustedLender: userDoc?.trustedLender ?? false,
    userDoc,
  };
}

/** Ensures a `users` row exists for the verified signed-in Clerk subject. */
export async function ensureUserRecord(
  ctx: MutationCtx
): Promise<AuthenticatedActor> {
  const actor = await requireAuthenticatedActor(ctx);
  if (actor.userDoc) {
    return actor;
  }

  const insertedId = await ctx.db.insert('users', {
    clerkId: actor.clerkId,
    displayName: actor.displayName,
    role: actor.role,
    trustedLender: false,
    createdAt: Date.now(),
  });
  const created = await ctx.db.get(insertedId);
  return {
    ...actor,
    userDoc: created,
  };
}

/** Enforces admin privileges inside Convex server functions. */
export async function requireAdminActor(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedActor> {
  const actor = await requireAuthenticatedActor(ctx);
  if (actor.role !== 'admin') {
    throw new Error('Forbidden: admin privileges are required for this action');
  }
  return actor;
}
