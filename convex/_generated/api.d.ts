import type { ApiFromModules, FilterApi, FunctionReference } from 'convex/server';
import type * as http from '../http.js';
import type * as loans from '../loans.js';
import type * as n8nActions from '../n8nActions.js';
import type * as security from '../security.js';
import type * as tools from '../tools.js';
import type * as users from '../users.js';

declare const fullApi: ApiFromModules<{
  http: typeof http;
  loans: typeof loans;
  n8nActions: typeof n8nActions;
  security: typeof security;
  tools: typeof tools;
  users: typeof users;
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, 'public'>>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, 'internal'>>;
