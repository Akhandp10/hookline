import { createHmac, timingSafeEqual } from 'crypto';

export const SIGNATURE_HEADER = 'hookline-signature';
const DEFAULT_TOLERANCE_SECONDS = 300;

/**
 * Signs `${timestamp}.${body}` with HMAC-SHA256.
 * Including the timestamp lets receivers reject replayed requests.
 */
export function signPayload(
  secret: string,
  body: string,
  timestamp = Math.floor(Date.now() / 1000),
) {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

/** Reference verifier for subscribers (also used in tests). */
export function verifySignature(
  secret: string,
  body: string,
  header: string,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  now = Math.floor(Date.now() / 1000),
): boolean {
  const parts = Object.fromEntries(
    header.split(',').map((p) => p.split('=', 2) as [string, string]),
  );
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || !parts.v1) return false;
  if (Math.abs(now - timestamp) > toleranceSeconds) return false;

  const expected = Buffer.from(signPayload(secret, body, timestamp).split('v1=')[1], 'hex');
  const received = Buffer.from(parts.v1, 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}
