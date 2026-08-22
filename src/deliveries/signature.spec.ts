import { signPayload, verifySignature } from './signature';

describe('webhook signatures', () => {
  const secret = 'whsec_test';
  const body = JSON.stringify({ hello: 'world' });
  const ts = 1_700_000_000;

  it('round-trips a valid signature', () => {
    expect(verifySignature(secret, body, signPayload(secret, body, ts), 300, ts)).toBe(true);
  });

  it('rejects a tampered body', () => {
    expect(verifySignature(secret, body + ' ', signPayload(secret, body, ts), 300, ts)).toBe(false);
  });

  it('rejects the wrong secret', () => {
    expect(verifySignature('whsec_other', body, signPayload(secret, body, ts), 300, ts)).toBe(
      false,
    );
  });

  it('rejects timestamps outside the tolerance window', () => {
    expect(verifySignature(secret, body, signPayload(secret, body, ts), 300, ts + 301)).toBe(false);
  });

  it('rejects malformed headers', () => {
    expect(verifySignature(secret, body, 'garbage', 300, ts)).toBe(false);
    expect(verifySignature(secret, body, `t=${ts},v1=abc`, 300, ts)).toBe(false);
  });
});
