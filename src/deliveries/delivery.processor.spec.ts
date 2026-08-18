import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { DeliveryProcessor } from './delivery.processor';
import { verifySignature } from './signature';

const SECRET = 'whsec_unit';

function setup(overrides: { attemptCount?: number; status?: string; active?: boolean } = {}) {
  const delivery = {
    id: 'del-1',
    status: overrides.status ?? 'PENDING',
    attemptCount: overrides.attemptCount ?? 0,
    endpoint: {
      id: 'ep-1',
      url: 'https://hooks.example.com/in',
      secret: SECRET,
      active: overrides.active ?? true,
    },
    event: { id: 'evt-1', type: 'order.created', createdAt: new Date(0), payload: { orderId: 1 } },
  };
  const prisma = {
    delivery: {
      findUnique: jest.fn().mockResolvedValue(delivery),
      update: jest.fn((args) => args),
    },
    deliveryAttempt: { create: jest.fn((args) => args) },
    endpoint: { update: jest.fn() },
    $transaction: jest.fn(async (ops) => ops),
  };
  const queue = { add: jest.fn() };
  const config = new ConfigService({
    DELIVERY_MAX_ATTEMPTS: 3,
    DELIVERY_TIMEOUT_MS: 1000,
    ALLOW_PRIVATE_ENDPOINTS: true,
  });
  const processor = new DeliveryProcessor(prisma as never, queue as never, config);
  const run = () => processor.process({ data: { deliveryId: 'del-1' } } as Job);
  return { prisma, queue, run };
}

const mockFetch = (status: number) =>
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(new Response(status === 204 ? null : 'body', { status }));

const updatedData = (prisma: ReturnType<typeof setup>['prisma']) =>
  prisma.delivery.update.mock.calls.at(-1)![0].data;

beforeAll(() => Logger.overrideLogger(false));
afterEach(() => jest.restoreAllMocks());

describe('DeliveryProcessor', () => {
  it('marks a 2xx response as succeeded and sends a verifiable signature', async () => {
    const fetchSpy = mockFetch(204);
    const { prisma, queue, run } = setup();
    await run();

    expect(updatedData(prisma)).toMatchObject({
      status: 'SUCCEEDED',
      attemptCount: 1,
      lastStatusCode: 204,
    });
    expect(queue.add).not.toHaveBeenCalled();

    const [, init] = fetchSpy.mock.calls[0];
    const headers = init!.headers as Record<string, string>;
    expect(verifySignature(SECRET, init!.body as string, headers['hookline-signature'])).toBe(true);
    expect(headers['hookline-attempt']).toBe('1');
  });

  it('schedules a delayed retry on a 5xx', async () => {
    mockFetch(503);
    const { prisma, queue, run } = setup();
    await run();

    expect(updatedData(prisma)).toMatchObject({ status: 'PENDING', attemptCount: 1 });
    expect(queue.add).toHaveBeenCalledWith(
      'deliver',
      { deliveryId: 'del-1' },
      expect.objectContaining({ jobId: 'del-1-2', delay: expect.any(Number) }),
    );
  });

  it('gives up after the final attempt', async () => {
    mockFetch(500);
    const { prisma, queue, run } = setup({ attemptCount: 2 });
    await run();

    expect(updatedData(prisma)).toMatchObject({
      status: 'FAILED',
      attemptCount: 3,
      nextAttemptAt: null,
    });
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('does not retry a non-retryable 4xx', async () => {
    mockFetch(400);
    const { prisma, queue, run } = setup();
    await run();

    expect(updatedData(prisma)).toMatchObject({ status: 'FAILED' });
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('disables the endpoint on 410 Gone', async () => {
    mockFetch(410);
    const { prisma, run } = setup();
    await run();

    expect(prisma.endpoint.update).toHaveBeenCalledWith({
      where: { id: 'ep-1' },
      data: { active: false },
    });
  });

  it('retries network errors and records the error message', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new TypeError('fetch failed', { cause: 'ECONNREFUSED' }));
    const { prisma, queue, run } = setup();
    await run();

    expect(updatedData(prisma)).toMatchObject({
      status: 'PENDING',
      lastStatusCode: null,
      lastError: 'ECONNREFUSED',
    });
    expect(queue.add).toHaveBeenCalled();
  });

  it('skips deliveries that are already settled', async () => {
    const fetchSpy = mockFetch(200);
    const { prisma, run } = setup({ status: 'SUCCEEDED' });
    await run();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.delivery.update).not.toHaveBeenCalled();
  });
});
