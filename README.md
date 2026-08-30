# Hookline

[![CI](https://github.com/Akhandp10/hookline/actions/workflows/ci.yml/badge.svg)](https://github.com/Akhandp10/hookline/actions/workflows/ci.yml)

A webhook delivery service. Your application publishes events to Hookline; Hookline fans them out to subscriber URLs with **HMAC-signed payloads**, **exponential-backoff retries**, and a **full per-attempt delivery log**, so you don't have to build retry queues and failure handling into every service that needs to notify someone.

Built with NestJS, PostgreSQL (Prisma), Redis (BullMQ) and TypeScript.

## Architecture

```mermaid
flowchart LR
    Client["Your service"] -- "POST /events<br/>(X-Api-Key)" --> API["Hookline API<br/>(NestJS)"]
    API -- "event + deliveries<br/>(one transaction)" --> PG[(PostgreSQL)]
    API -- "enqueue job per delivery" --> Q[(Redis / BullMQ)]
    Q --> W["Delivery worker"]
    W -- "signed POST" --> S1["Subscriber A"]
    W -- "signed POST" --> S2["Subscriber B"]
    W -- "attempt log, status" --> PG
    W -- "delayed retry job" --> Q
```

1. `POST /events` stores the event and creates one `Delivery` row per matching endpoint in a single transaction, then enqueues a job per delivery.
2. The worker signs the payload, POSTs it with a timeout, and records a `DeliveryAttempt` (status code, latency, truncated response body).
3. On a retryable failure it schedules a delayed job with backoff; after the final attempt the delivery is marked `FAILED` and can be replayed manually.

## Features

- **Signed payloads**: `Hookline-Signature: t=<unix>,v1=<hmac-sha256>` over `"<t>.<body>"`, verified with a constant-time comparison; the timestamp lets receivers reject replays older than 5 minutes.
- **Retries with backoff**: 10s → 20s → 40s … capped at 1h, with ±20% jitter. Retries on network errors, timeouts, 408, 429 and 5xx; other 4xx are treated as permanent.
- **410 Gone auto-disable**: an endpoint that returns 410 is deactivated so you stop hammering it.
- **Idempotent publishing**: send an `Idempotency-Key` header and repeated requests return the original event (200 + `Idempotent-Replayed: true`) instead of creating duplicates, including under concurrent requests.
- **Event filtering**: endpoints subscribe to exact types (`order.created`), prefixes (`order.*`) or everything.
- **SSRF protection**: the worker resolves the endpoint host at send time and refuses loopback, private, link-local (e.g. cloud metadata `169.254.169.254`) and CGNAT addresses.
- **Delivery observability**: per-attempt logs, cursor-paginated delivery listing with status filter, manual replay, and per-endpoint success rate with p50/p95 latency.
- **Auth**: JWT for users; hashed (SHA-256), revocable, prefix-identifiable API keys for servers.
- **Rate limiting**: per-credential (falls back to IP), with stricter limits on login and register.
- **Ops**: liveness (`/health`) and readiness (`/health/ready`: checks Postgres and Redis and reports queue depth), multi-stage Docker image running as non-root, OpenAPI docs at `/docs`.

## Quick start

Requirements: Node 20+ and Docker.

```bash
git clone https://github.com/Akhandp10/hookline.git && cd hookline
npm install
cp .env.example .env            # set ALLOW_PRIVATE_ENDPOINTS=true to test against localhost
docker compose up -d            # Postgres on :5433, Redis on :6380
npx prisma migrate deploy
npm run start:dev               # http://localhost:3000, docs at /docs
```

Or run the whole stack in containers:

```bash
docker compose --profile app up --build
```

### Try it

```bash
# 1. Create an account and an API key
TOKEN=$(curl -s localhost:3000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"email":"me@example.com","password":"a-long-password"}' | jq -r .accessToken)
KEY=$(curl -s localhost:3000/api/v1/api-keys -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"name":"local"}' | jq -r .key)

# 2. Register an endpoint (the response includes its signing secret)
curl -s localhost:3000/api/v1/endpoints -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"url":"http://localhost:4000/hook","eventTypes":["order.*"]}'

# 3. Start the example receiver with that secret, then publish an event
HOOKLINE_SECRET=whsec_... node examples/receiver.js
curl -s localhost:3000/api/v1/events -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -H 'Idempotency-Key: order-42-created' \
  -d '{"type":"order.created","payload":{"orderId":42}}'
```

## API

All routes are under `/api/v1` and accept either `Authorization: Bearer <jwt>` or `X-Api-Key: <key>` unless noted.

| Method | Route | Description |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Get a JWT (no auth) |
| GET | `/auth/me` | Current user (JWT) |
| POST / GET / DELETE | `/api-keys`, `/api-keys/:id` | Create, list, revoke API keys (JWT only) |
| POST / GET | `/endpoints` | Create (returns secret) / list endpoints |
| GET / PATCH / DELETE | `/endpoints/:id` | Read, update, delete an endpoint |
| POST | `/endpoints/:id/rotate-secret` | Issue a new signing secret |
| GET | `/endpoints/:id/deliveries?status=&cursor=&limit=` | Delivery history |
| GET | `/endpoints/:id/stats?hours=24` | Success rate and latency percentiles |
| POST | `/events` | Publish an event (supports `Idempotency-Key`) |
| GET | `/events`, `/events/:id` | Events, with deliveries and attempts |
| GET | `/deliveries/:id` | Delivery with full attempt log |
| POST | `/deliveries/:id/replay` | Retry a failed delivery |

### Webhook request format

```http
POST /your/webhook HTTP/1.1
Content-Type: application/json
Hookline-Signature: t=1733040000,v1=5f2b…
Hookline-Event-Id: 3f0c…
Hookline-Delivery-Id: 9a1e…
Hookline-Attempt: 1

{"id":"3f0c…","type":"order.created","createdAt":"2026-12-01T08:00:00.000Z","data":{"orderId":42}}
```

See [`examples/receiver.js`](examples/receiver.js) for a dependency-free verifier.

## Design notes

- **Database first, queue second.** Events and deliveries are committed before jobs are enqueued, and the worker treats Postgres as the source of truth (it skips deliveries that are no longer `PENDING`), so a duplicate or replayed job can't double-deliver a settled webhook.
- **Retries are explicit jobs, not BullMQ's built-in retry.** Each attempt gets its own deterministic job id (`<deliveryId>-<n>`), which keeps `nextAttemptAt` visible in the database and makes scheduling idempotent.
- **Secrets never leave the API after creation.** Endpoint secrets are returned only on create or rotate; API keys are stored only as hashes.

## Testing

```bash
npm test            # unit tests: signing, backoff, SSRF guard, event matching, worker logic
npm run test:e2e    # full flow against real Postgres + Redis (requires docker compose up)
npm run lint
```

CI runs lint, a format check, the build, unit tests with coverage, migrations, and the end-to-end suite against Postgres and Redis service containers.

## License

MIT
