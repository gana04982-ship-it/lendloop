import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildOverdueIdempotencyKey,
  formatAutomationActivity,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../../convex/security';
import {
  canManageToolListing,
  canTransitionLoan,
  dateRangesOverlap,
  isValidDateRange,
  minimizeLoanWebhookPayload,
  projectPublicTool,
} from '../lib/domain';

describe('Webhook HMAC signing & replay protection', () => {
  const secret = 'test_hmac_secret_32_bytes_minimum_value';

  it('verifies a valid timestamped signature', async () => {
    const body = JSON.stringify({ loanId: 'loan_1', status: 'approved' });
    const ts = 1_796_220_000;
    const sig = await signWebhookPayload(secret, ts, body);

    const result = await verifyWebhookSignature({
      secret,
      signature: sig,
      timestampHeader: String(ts),
      rawBody: body,
      nowSec: ts + 30,
    });
    expect(result.ok).toBe(true);
  });

  it('rejects tampered payloads and expired timestamps', async () => {
    const ts = 1_796_220_000;
    const sig = await signWebhookPayload(secret, ts, '{"loanId":"loan_1"}');

    const tampered = await verifyWebhookSignature({
      secret,
      signature: sig,
      timestampHeader: String(ts),
      rawBody: '{"loanId":"loan_2"}',
      nowSec: ts + 10,
    });
    expect(tampered.ok).toBe(false);

    const expired = await verifyWebhookSignature({
      secret,
      signature: sig,
      timestampHeader: String(ts),
      rawBody: '{"loanId":"loan_1"}',
      nowSec: ts + 600,
    });
    expect(expired.ok).toBe(false);
  });

  it('generates deterministic daily overdue idempotency keys & human relative labels', () => {
    expect(buildOverdueIdempotencyKey('loan_42', '2026-12-02')).toBe('overdue:loan_42:2026-12-02');
    const now = Date.UTC(2026, 11, 4, 12, 0, 0);
    const twoDaysAgo = Date.UTC(2026, 11, 2, 9, 0, 0);
    expect(formatAutomationActivity('Overdue reminder sent', twoDaysAgo, now)).toBe(
      'Reminder sent 2 days ago'
    );
  });
});

describe('Domain RBAC, date-range, and data-minimization guarantees', () => {
  it('strips owner PII from public tool projections and webhook payloads', () => {
    const projected = projectPublicTool({
      id: 't1',
      name: 'Cordless Drill',
      category: 'power tools',
      available: true,
      ownerId: 'user_secret_123',
      ownerName: 'Alice Neighbor',
      ownerEmail: 'alice@example.com',
      description: '18V brushless kit',
    });
    expect(projected).toEqual({
      id: 't1',
      name: 'Cordless Drill',
      category: 'power tools',
      available: true,
    });
    expect('ownerId' in projected).toBe(false);
    expect('ownerEmail' in projected).toBe(false);

    const payload = minimizeLoanWebhookPayload({
      loanId: 'l1',
      toolName: 'Cordless Drill',
      status: 'approved',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
      recipientRole: 'borrower',
      eventType: 'loan.approved',
      idempotencyKey: 'loan:l1:approved',
    });
    expect(Object.keys(payload)).not.toContain('ownerEmail');
    expect(Object.keys(payload)).not.toContain('borrowerEmail');
  });

  it('enforces date ordering, overlap detection, and strict RBAC rules', () => {
    expect(isValidDateRange('2026-12-03', '2026-12-05')).toBe(true);
    expect(isValidDateRange('2026-12-06', '2026-12-05')).toBe(false);
    expect(dateRangesOverlap('2026-12-03', '2026-12-05', '2026-12-05', '2026-12-07')).toBe(true);
    expect(dateRangesOverlap('2026-12-03', '2026-12-05', '2026-12-06', '2026-12-07')).toBe(false);

    expect(canManageToolListing({ userId: 'u2', role: 'user' }, 'u1', 'delete')).toBe(false);
    expect(canManageToolListing({ userId: 'u2', role: 'admin' }, 'u1', 'delete')).toBe(true);
    expect(canManageToolListing({ userId: 'u2', role: 'admin' }, 'u1', 'edit')).toBe(false);

    expect(
      canTransitionLoan({ userId: 'borrower', role: 'user' }.userId, {
        ownerId: 'owner',
        borrowerId: 'borrower',
        status: 'pending',
      }, 'approved')
    ).toBe(false);
    expect(
      canTransitionLoan('owner', {
        ownerId: 'owner',
        borrowerId: 'borrower',
        status: 'pending',
      }, 'approved')
    ).toBe(true);
    expect(
      canTransitionLoan('borrower', {
        ownerId: 'owner',
        borrowerId: 'borrower',
        status: 'approved',
      }, 'returned')
    ).toBe(true);
  });
});

describe('Exported n8n workflow JSON integrity', () => {
  it('validates all workflow JSON files contain no hardcoded secrets and configure error handling', () => {
    const workflowsDir = path.resolve(process.cwd(), 'workflows');
    const files = [
      'request-notification.json',
      'overdue-reminders.json',
      'error-handler.json',
    ];
    for (const file of files) {
      const raw = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
      const parsed = JSON.parse(raw) as {
        name: string;
        nodes: Array<{ id: string; name: string }>;
        settings?: { errorWorkflow?: string };
      };
      expect(parsed.nodes.length).toBeGreaterThan(0);
      expect(raw).not.toMatch(/sk_test_|pk_test_|xoxb-|whsec_/i);
      if (file !== 'error-handler.json') {
        expect(parsed.settings?.errorWorkflow).toBe('LendLoop Error Handler');
      }
    }
  });
});
