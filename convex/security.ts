const encoder = new TextEncoder();

/** Converts an ArrayBuffer to lowercase hexadecimal text. */
function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Constant-time string equality check over equal-length UTF-8 byte buffers. */
export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  if (bytesA.length !== bytesB.length || bytesA.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/** Computes a versioned HMAC-SHA256 signature over `${timestampSec}.${rawBody}`. */
export async function signWebhookPayload(
  secret: string,
  timestampSec: number | string,
  rawBody: string
): Promise<string> {
  if (!secret) {
    throw new Error('Missing webhook signing secret');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${timestampSec}.${rawBody}`)
  );
  return `sha256=${toHex(digest)}`;
}

export interface VerifyWebhookInput {
  secret: string;
  signature: string | null | undefined;
  timestampHeader: string | null | undefined;
  rawBody: string;
  nowSec?: number;
  maxSkewSeconds?: number;
}

export interface VerifyWebhookResult {
  ok: boolean;
  reason?: string;
}

/** Verifies HMAC-SHA256 webhook authenticity and rejects stale timestamps. */
export async function verifyWebhookSignature(
  input: VerifyWebhookInput
): Promise<VerifyWebhookResult> {
  if (!input.secret) {
    return { ok: false, reason: 'Webhook secret not configured' };
  }
  if (!input.signature || !input.timestampHeader) {
    return { ok: false, reason: 'Missing signature or timestamp header' };
  }
  const tsNum = Number(input.timestampHeader);
  if (!Number.isFinite(tsNum) || !Number.isInteger(tsNum)) {
    return { ok: false, reason: 'Invalid timestamp header' };
  }
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const maxSkew = input.maxSkewSeconds ?? 300;
  if (Math.abs(nowSec - tsNum) > maxSkew) {
    return { ok: false, reason: 'Timestamp outside allowed replay window' };
  }
  const expected = await signWebhookPayload(input.secret, tsNum, input.rawBody);
  if (!constantTimeEqual(input.signature, expected)) {
    return { ok: false, reason: 'HMAC signature mismatch' };
  }
  return { ok: true };
}

/** Deterministic daily key preventing duplicate overdue reminders for a loan. */
export function buildOverdueIdempotencyKey(loanId: string, utcDate: string): string {
  return `overdue:${loanId}:${utcDate}`;
}

/** Formats recent automation timestamps cleanly for UI cards (e.g. "Reminder sent 2 days ago"). */
export function formatAutomationActivity(
  summary: string | undefined,
  sentAtMs: number | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!summary && !sentAtMs) {
    return null;
  }
  if (!sentAtMs) {
    return summary ?? null;
  }
  const diffDays = Math.max(0, Math.floor((nowMs - sentAtMs) / (1000 * 60 * 60 * 24)));
  if (diffDays === 0) {
    return summary?.toLowerCase().includes('reminder')
      ? 'Reminder sent today'
      : summary ?? 'Updated today';
  }
  if (diffDays === 1) {
    return 'Reminder sent 1 day ago';
  }
  return `Reminder sent ${diffDays} days ago`;
}
