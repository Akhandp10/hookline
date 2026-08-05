import { createHash, randomBytes } from 'crypto';

export const API_KEY_PREFIX = 'hl_live_';

export function generateApiKey() {
  const raw = `${API_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
  return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, API_KEY_PREFIX.length + 6) };
}

export function hashApiKey(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}
