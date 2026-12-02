import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { httpAction } from './_generated/server';
import { verifyWebhookSignature } from './security';

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Signed endpoint polled daily by n8n to discover overdue active loans. */
http.route({
  path: '/api/n8n/overdue-loans',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WEBHOOK_SECRET ?? '';
    const check = await verifyWebhookSignature({
      secret,
      signature: request.headers.get('X-LendLoop-Signature'),
      timestampHeader: request.headers.get('X-LendLoop-Timestamp'),
      rawBody: 'GET:/api/n8n/overdue-loans',
    });
    if (!check.ok) {
      return jsonResponse({ ok: false, error: check.reason }, 401);
    }

    const todayUtc = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.loans.getOverdueLoansForAutomation, {
      todayUtc,
    });
    return jsonResponse({ ok: true, todayUtc, loans });
  }),
});

/** Signed idempotent callback written by n8n after dispatching a daily overdue reminder. */
http.route({
  path: '/api/n8n/mark-reminded',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WEBHOOK_SECRET ?? '';
    const rawBody = await request.text();
    const check = await verifyWebhookSignature({
      secret,
      signature: request.headers.get('X-LendLoop-Signature'),
      timestampHeader: request.headers.get('X-LendLoop-Timestamp'),
      rawBody,
    });
    if (!check.ok) {
      return jsonResponse({ ok: false, error: check.reason }, 401);
    }

    let parsed: {
      loanId?: string;
      idempotencyKey?: string;
      sentAt?: number;
      summary?: string;
    };
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload' }, 400);
    }

    if (!parsed.loanId || !parsed.idempotencyKey) {
      return jsonResponse(
        { ok: false, error: 'loanId and idempotencyKey are required' },
        400
      );
    }

    const res = await ctx.runMutation(internal.loans.recordAutomationActivity, {
      loanId: parsed.loanId as Id<'loans'>,
      idempotencyKey: parsed.idempotencyKey,
      kind: 'overdue_reminder',
      summary: parsed.summary ?? 'Overdue reminder sent',
      sentAt: typeof parsed.sentAt === 'number' ? parsed.sentAt : Date.now(),
    });

    return jsonResponse(res, 200);
  }),
});

export default http;
