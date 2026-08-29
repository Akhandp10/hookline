// Minimal webhook receiver that verifies Hookline signatures.
// Usage: HOOKLINE_SECRET=whsec_... node examples/receiver.js
const http = require('http');
const crypto = require('crypto');

const SECRET = process.env.HOOKLINE_SECRET;
const TOLERANCE_SECONDS = 300;

function verify(rawBody, header) {
  const parts = Object.fromEntries((header || '').split(',').map((p) => p.split('=', 2)));
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE_SECONDS) return false;

  const expected = crypto.createHmac('sha256', SECRET).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(parts.v1, 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      // Verify against the raw body - re-serialised JSON won't match the signature
      if (!verify(raw, req.headers['hookline-signature'])) {
        res.writeHead(401).end('invalid signature');
        return;
      }
      const event = JSON.parse(raw);
      console.log(`received ${event.type} (${event.id}), attempt ${req.headers['hookline-attempt']}`);
      res.writeHead(200).end('ok');
    });
  })
  .listen(4000, () => console.log('listening on http://localhost:4000'));
