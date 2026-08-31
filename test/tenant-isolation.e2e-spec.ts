import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { AppModule } from '../src/app.module';

type Headers = Record<string, string>;

/**
 * One receiver gets every webhook; the URL path says which endpoint it was meant for.
 * Runs against real Postgres + Redis, like the delivery test.
 */
describe('Tenant isolation (e2e)', () => {
  let app: INestApplication;
  let receiver: Server;
  let baseUrl: string;
  let alice: Headers;
  let bob: Headers;
  const received: { path: string; eventId: string }[] = [];

  beforeAll(async () => {
    Logger.overrideLogger(['error']);

    receiver = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ path: req.url!, eventId: JSON.parse(body).id });
        res.writeHead(200).end();
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    alice = await newUser();
    bob = await newUser();
    // Alice has one endpoint per tenant and one without; Bob reuses the name "tenant-a"
    await newEndpoint(alice, '/alice/a', 'tenant-a').expect(201);
    await newEndpoint(alice, '/alice/b', 'tenant-b').expect(201);
    await newEndpoint(alice, '/alice/none').expect(201);
    await newEndpoint(bob, '/bob/a', 'tenant-a').expect(201);
  });

  afterAll(async () => {
    await app?.close();
    receiver?.close();
  });

  async function newUser(): Promise<Headers> {
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `${randomUUID()}@test.dev`, password: 'e2e-password' })
      .expect(201);
    return { Authorization: `Bearer ${body.accessToken}` };
  }

  function newEndpoint(user: Headers, path: string, tenantId?: unknown) {
    return request(app.getHttpServer())
      .post('/api/v1/endpoints')
      .set(user)
      .send({ url: baseUrl + path, tenantId });
  }

  function publish(user: Headers, tenantId?: unknown, key?: string) {
    const req = request(app.getHttpServer()).post('/api/v1/events').set(user);
    if (key) req.set('Idempotency-Key', key);
    return req.send({ type: 'payment.succeeded', payload: { secret: `of ${tenantId}` }, tenantId });
  }

  /** Waits until every delivery of the event is settled, then returns the paths that got it. */
  async function pathsThatReceived(user: Headers, eventId: string): Promise<string[]> {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const { body } = await request(app.getHttpServer())
        .get(`/api/v1/events/${eventId}`)
        .set(user)
        .expect(200);
      if (body.deliveries.every((d: { status: string }) => d.status === 'SUCCEEDED')) break;
      if (Date.now() > deadline) throw new Error('Deliveries did not finish in time');
      await new Promise((r) => setTimeout(r, 50));
    }
    return received.filter((r) => r.eventId === eventId).map((r) => r.path);
  }

  it.each([
    ['tenant-a', '/alice/a'],
    ['tenant-b', '/alice/b'],
    [undefined, '/alice/none'],
    [null, '/alice/none'],
  ])('delivers an event with tenantId %s only to %s', async (tenantId, path) => {
    const { body: event } = await publish(alice, tenantId).expect(202);
    expect(event.tenantId).toBe(tenantId ?? null);
    expect(event.deliveries).toHaveLength(1);
    expect(await pathsThatReceived(alice, event.id)).toEqual([path]);
  });

  it.each(['unknown', 'TENANT-A', 'tenant-a '])(
    'accepts an event for tenant "%s" without delivering it to anyone',
    async (tenantId) => {
      const { body: event } = await publish(alice, tenantId).expect(202);
      expect(event.deliveries).toEqual([]);
    },
  );

  it('returns the original event when the same tenant repeats a key', async () => {
    const key = randomUUID();
    const first = await publish(alice, 'tenant-a', key).expect(202);
    const repeat = await publish(alice, 'tenant-a', key).expect(200);
    expect(repeat.body.id).toBe(first.body.id);
    expect(repeat.headers['idempotent-replayed']).toBe('true');
    expect(await pathsThatReceived(alice, first.body.id)).toEqual(['/alice/a']);
  });

  it.each([
    ['tenant-a', 'tenant-b'],
    ['tenant-a', undefined],
    [undefined, 'tenant-a'],
  ])('returns 409 when a key used by %s is reused by %s', async (first, second) => {
    const key = randomUUID();
    const { body: original } = await publish(alice, first, key).expect(202);
    const { body } = await publish(alice, second, key).expect(409);
    expect(body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Idempotency-Key was already used with a different tenantId',
    });
    expect(JSON.stringify(body)).not.toContain(original.id);
  });

  it('keeps tenants apart when they race with the same key', async () => {
    const key = randomUUID();
    const tenants = Array.from({ length: 40 }, (_, i) => (i % 2 ? 'tenant-a' : 'tenant-b'));
    const responses = await Promise.all(
      tenants.map(async (tenantId) => ({ tenantId, res: await publish(alice, tenantId, key) })),
    );

    const created = responses.filter((r) => r.res.status === 202);
    expect(created).toHaveLength(1);
    const winner = created[0];
    for (const { tenantId, res } of responses) {
      if (tenantId === winner.tenantId) {
        expect([200, 202]).toContain(res.status);
        expect(res.body.id).toBe(winner.res.body.id);
      } else {
        expect(res.status).toBe(409);
      }
    }
  });

  it.each([[''], ['x'.repeat(101)], [42], [['tenant-a']], [{ not: null }]])(
    'rejects the invalid tenantId %j',
    async (tenantId) => {
      await newEndpoint(alice, '/invalid', tenantId).expect(400);
      await publish(alice, tenantId).expect(400);
    },
  );

  it('accepts a tenantId of 100 characters', async () => {
    await publish(alice, 'x'.repeat(100)).expect(202);
  });

  it('shows the tenant of an endpoint and never changes it', async () => {
    const user = await newUser();
    const { body: endpoint } = await newEndpoint(user, '/fixed', 'tenant-a').expect(201);
    expect(endpoint.tenantId).toBe('tenant-a');

    const { body: patched } = await request(app.getHttpServer())
      .patch(`/api/v1/endpoints/${endpoint.id}`)
      .set(user)
      .send({ tenantId: 'tenant-b', description: 'changed' })
      .expect(200);
    expect(patched).toMatchObject({ tenantId: 'tenant-a', description: 'changed' });
  });
});
