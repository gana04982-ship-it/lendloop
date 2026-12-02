# LendLoop

> *Borrow what you need. Lend what you don't.*

LendLoop is a neighborhood tool-lending board built with **Next.js (App Router)**, **Clerk**, **Convex**, **TypeScript**, and **n8n** workflow automation.

---

## Architecture

```
+-----------------------+        Clerk JWT         +-------------------------------+
|  Next.js App Router   | -----------------------> |            Convex             |
|  - Public Board (/)   |                          |  - RBAC Queries & Mutations   |
|  - Auth Workspace     | <----------------------- |  - Scheduled InternalActions  |
+-----------------------+    Live reactive sync    |  - Signed HTTP Router Routes  |
                                                   +-------------------------------+
                                                      |                         ^
                     POST signed + minimized event    |                         |
                     (X-LendLoop-Signature, TS)       v                         |
                                                   +-------------------------------+
                                                   |        n8n (Docker)           |
                                                   |  1. request-notification.json |
                                                   |  2. overdue-reminders.json    |
                                                   |  3. error-handler.json        |
                                                   +-------------------------------+
```

### Core Features

- **Public Read-Only Board (`/`):** Unauthenticated visitors see strictly available tool **names and categories only** (`api.tools.listPublicAvailable`), with a **"Sign in to lend or borrow"** CTA wired to Clerk. No owner names, emails, or descriptions are exposed publicly.
- **Authenticated Workspace:** Signed-in neighbors can publish tools, browse and filter the full catalog by category, request date ranges (overlap-checked against approved loans), approve/decline incoming requests on their own tools, and mark approved loans as returned.
- **Server-Enforced RBAC (`convex/authz.ts`, `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts`):**
  - Identity and role (`admin` vs `user`) are derived strictly inside Convex from `ctx.auth.getUserIdentity()` and the `users` table—never from client parameters.
  - `admin`: Can delete any non-active listing, inspect all loans (`listAllLoansAdmin`), and mark members as **Trusted Lender** (`setTrustedLender`).
  - `user`: Can edit/delete only their own listings, decide only incoming requests on their own tools, and mark returned only loans where they are the borrower or owner.
- **Bonus Loan Automation Activity:** Each loan card renders live status feedback such as `"Reminder sent 2 days ago"` or `"Notification sent (approved)"` synced from `automationEvents`.

---

## Automated Workflows (`./workflows`)

1. **`workflows/request-notification.json`**
   - Triggered by `convex/n8nActions.ts` whenever a borrow request is created, approved, declined, or returned.
   - Verifies `X-LendLoop-Timestamp` (300s replay window) and `X-LendLoop-Signature` (`sha256=<hex>` over `${ts}.${rawBody}`) using constant-time `crypto.timingSafeEqual`.
   - Strips payloads down to minimal non-PII fields (`loanId`, `toolName`, `status`, `startDate`, `endDate`, `recipientRole`, `idempotencyKey`) and retries transient delivery failures (3 attempts).
2. **`workflows/overdue-reminders.json`**
   - Runs daily at `09:00 UTC` via Schedule Trigger.
   - Signs a `GET /api/n8n/overdue-loans` request to Convex, deduplicates per `overdue:<loanId>:<YYYY-MM-DD>`, sends a minimal reminder, and performs an idempotent signed callback to `POST /api/n8n/mark-reminded`.
   - Convex checks `automationEvents.by_idempotency_key` before writing so retries never duplicate reminder records.
3. **`workflows/error-handler.json`**
   - Attached as `errorWorkflow` on both workflows so failed executions log sanitized diagnostics and optionally alert `N8N_NOTIFICATION_WEBHOOK_URL` rather than failing silently.

---

## Security & Data-Minimization Decisions

- **Strict Public Projection:** Unauthenticated queries return `_id`, `name`, and `category` only.
- **No Secrets in Code or Exported Workflows:** Workflow JSON files read `LENDLOOP_WEBHOOK_SECRET`, `LENDLOOP_CONVEX_HTTP_URL`, and `N8N_NOTIFICATION_WEBHOOK_URL` from Docker/n8n runtime environment variables only.
- **Bidirectional HMAC Authentication + Anti-Replay:** Both `Convex -> n8n` and `n8n -> Convex` HTTP requests carry `X-LendLoop-Timestamp` and `X-LendLoop-Signature`, verified in constant time within a 5-minute window (`convex/security.ts`).
- **Idempotency Keys:** Every reminder write-back carries a deterministic daily key (`overdue:<loanId>:<date>`) enforced via an indexed Convex lookup (`by_idempotency_key`).

---

## Local Setup

### 1. Environment Variables

Copy `.env.example` to `.env.local` and `.env` (for Docker Compose):

| Variable | Description |
| :--- | :--- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key |
| `CLERK_SECRET_KEY` | Clerk server secret key |
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk Issuer URL for Convex (`convex` JWT template) |
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment WebSocket URL |
| `CONVEX_SITE_URL` | Convex HTTP Actions base URL (`.convex.site`) |
| `N8N_WEBHOOK_SECRET` | Shared 32-byte hex secret set in both `.env` and Convex dashboard env |
| `N8N_REQUEST_WEBHOOK_URL` | Convex env var pointing to n8n webhook URL (`http://host.docker.internal:5678/...` or tunnel) |
| `N8N_NOTIFICATION_WEBHOOK_URL` | Optional Slack/Discord/webhook receiver for n8n alerts |

### 2. Install & Run Tests

```bash
npm install
npm run typecheck
npm test
npm run build
```

### 3. Start Convex & Next.js

1. Configure a Clerk JWT template named `convex`, then push Convex schema & set Convex runtime env vars (`CLERK_JWT_ISSUER_DOMAIN`, `N8N_WEBHOOK_SECRET`, `N8N_REQUEST_WEBHOOK_URL`):
   ```bash
   npx convex dev
   ```
2. Start Next.js:
   ```bash
   npm run dev
   ```

### 4. Start n8n with Docker Compose

```bash
docker compose up -d n8n
```

Open `http://localhost:5678`, import the 3 JSON workflows mounted at `/home/node/workflows` (or `./workflows/`), verify `LendLoop Error Handler` is active first, then activate `LendLoop Request Notification` and `LendLoop Overdue Reminders`.

---

## What I Would Change for Production

1. **Clerk Webhook User/Role Sync:** Provision and sync user roles (`admin` / `user`) via verified Svix webhooks from Clerk rather than lazy mutation bootstrap (`syncCurrentUser`), and lock admin grants strictly to Clerk organization roles/metadata.
2. **Dead-Letter Queue & Exponential Backoff:** Persist failed n8n webhook dispatches cleanly in Convex with scheduled exponential retries and an admin retry button in the UI instead of relying solely on single-action failures.
3. **Private Notification Routing:** Store encrypted/private notification preferences server-side or inside Clerk's backend API resolved by an internal notification worker, keeping email/phone PII completely outside n8n execution logs.
4. **Rate Limiting & Audit Retention:** Add IP/token rate limiting in front of `/api/n8n/*` HTTP actions and enforce retention/TTL policies on `automationEvents`.
5. **End-to-End Integration CI:** Run `convex-test` + Playwright E2E tests against an ephemeral Clerk test user & local Convex backend in CI.
