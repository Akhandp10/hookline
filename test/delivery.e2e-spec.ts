import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createServer, IncomingHttpHeaders, Server } from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { verifySignature } from '../src/deliveries/signature';

/**
 * Full flow against real Postgres + Redis:
 * register -> API key -> endpoint -> publish event -> worker delivers a signed webhook.
 */
describe('Webhook delivery (e2e)', () => {
  let app: INestApplication;
  let receiver: Server;
  let receiverUrl: string;
  const received: { headers: IncomingHttpHeaders; body: string }[] = [];

  beforeAll(async () => {
    process.env.ALLOW_PRIVATE_ENDPOINTS = 'true';
    Logger.overrideLogger(['error']);

    receiver = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        res.writeHead(200).end();
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, resolve));
    receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    receiver?.close();
  });

  it('delivers a signed event to a subscribed endpoint', async () => {
    const http = request(app.getHttpServer());
    const email = `e2e-${Date.now()}@test.dev`;

    const { body: auth } = await http
      .post('/api/v1/auth/register')
      .send({ email, password: 'e2e-password' })
      .expect(201);
    const bearer = { Authorization: `Bearer ${auth.accessToken}` };

    const { body: key } = await http
      .post('/api/v1/api-keys')
      .set(bearer)
      .send({ name: 'e2e' })
      .expect(201);
    const apiKey = { 'x-api-key': key.key };

    const { body: endpoint } = await http
      .post('/api/v1/endpoints')
      .set(apiKey)
      .send({ url: receiverUrl, eventTypes: ['invoice.*'] })
      .expect(201);

    const { body: event } = await http
      .post('/api/v1/events')
      .set(apiKey)
      .send({ type: 'invoice.paid', payload: { invoiceId: 'inv_1', amount: 4200 } })
      .expect(202);
    expect(event.deliveries).toHaveLength(1);

    // Wait for the worker to deliver
    const deadline = Date.now() + 10_000;
    while (received.length === 0 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 100));
    expect(received).toHaveLength(1);

    const [hit] = received;
    expect(
      verifySignature(endpoint.secret, hit.body, hit.headers['hookline-signature'] as string),
    ).toBe(true);
    expect(JSON.parse(hit.body)).toMatchObject({
      id: event.id,
      type: 'invoice.paid',
      data: { invoiceId: 'inv_1' },
    });

    // Delivery log reflects the successful attempt
    let status = 'PENDING';
    while (status === 'PENDING' && Date.now() < deadline) {
      const { body } = await http
        .get(`/api/v1/deliveries/${event.deliveries[0].id}`)
        .set(apiKey)
        .expect(200);
      status = body.status;
      if (status === 'PENDING') await new Promise((r) => setTimeout(r, 100));
    }
    expect(status).toBe('SUCCEEDED');
  });

  it('rejects requests without credentials', async () => {
    await request(app.getHttpServer()).get('/api/v1/endpoints').expect(401);
  });
});
