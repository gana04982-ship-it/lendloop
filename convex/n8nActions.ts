import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction } from './_generated/server';
import { loanStatusValidator } from './schema';
import { signWebhookPayload } from './security';
import { minimizeLoanWebhookPayload } from '../src/lib/domain';

/** Sends a signed, data-minimized loan webhook to n8n with automatic retry tracking. */
export const dispatchRequestNotification = internalAction({
  args: {
    loanId: v.id('loans'),
    toolName: v.string(),
    status: loanStatusValidator,
    startDate: v.string(),
    endDate: v.string(),
    recipientRole: v.union(v.literal('owner'), v.literal('borrower')),
    eventType: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!webhookUrl || !secret) {
      console.warn('Skipping n8n dispatch: N8N_REQUEST_WEBHOOK_URL or N8N_WEBHOOK_SECRET unset');
      return { skipped: true };
    }

    const payload = minimizeLoanWebhookPayload({
      loanId: args.loanId,
      toolName: args.toolName,
      status: args.status,
      startDate: args.startDate,
      endDate: args.endDate,
      recipientRole: args.recipientRole,
      eventType: args.eventType,
      idempotencyKey: args.idempotencyKey,
    });
    const rawBody = JSON.stringify(payload);
    const ts = Math.floor(Date.now() / 1000);
    const signature = await signWebhookPayload(secret, ts, rawBody);

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-LendLoop-Timestamp': String(ts),
        'X-LendLoop-Signature': signature,
      },
      body: rawBody,
    });

    if (!response.ok) {
      await ctx.runMutation(internal.loans.recordAutomationActivity, {
        loanId: args.loanId,
        idempotencyKey: `${args.idempotencyKey}:err:${response.status}`,
        kind: 'webhook_error',
        summary: `Webhook failed (${response.status})`,
        sentAt: Date.now(),
      });
      throw new Error(`n8n webhook returned HTTP ${response.status}`);
    }

    await ctx.runMutation(internal.loans.recordAutomationActivity, {
      loanId: args.loanId,
      idempotencyKey: args.idempotencyKey,
      kind: 'request_notification',
      summary: `Notification sent (${args.status})`,
      sentAt: Date.now(),
    });

    return { ok: true };
  },
});
