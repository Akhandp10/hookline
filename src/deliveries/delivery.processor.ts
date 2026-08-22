import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { isRetryable, retryDelayMs } from './backoff';
import { DELIVERY_QUEUE, DeliveryJob } from './delivery.queue';
import { SIGNATURE_HEADER, signPayload } from './signature';
import { assertPublicUrl } from './ssrf-guard';

const MAX_STORED_RESPONSE = 2048;

@Processor(DELIVERY_QUEUE, { concurrency: 20 })
export class DeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(DeliveryProcessor.name);
  private readonly maxAttempts: number;
  private readonly timeoutMs: number;
  private readonly allowPrivate: boolean;

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
    config: ConfigService,
  ) {
    super();
    this.maxAttempts = config.get<number>('DELIVERY_MAX_ATTEMPTS', 6);
    this.timeoutMs = config.get<number>('DELIVERY_TIMEOUT_MS', 10_000);
    this.allowPrivate = config.get<boolean>('ALLOW_PRIVATE_ENDPOINTS', false);
  }

  async process(job: Job<DeliveryJob>) {
    const delivery = await this.prisma.delivery.findUnique({
      where: { id: job.data.deliveryId },
      include: { endpoint: true, event: true },
    });
    // Already settled (e.g. a duplicate job after replay) - nothing to do
    if (!delivery || delivery.status !== 'PENDING') return;

    const { endpoint, event } = delivery;
    if (!endpoint.active) {
      await this.prisma.delivery.update({
        where: { id: delivery.id },
        data: { status: 'FAILED', lastError: 'Endpoint disabled', nextAttemptAt: null },
      });
      return;
    }

    const attempt = delivery.attemptCount + 1;
    const body = JSON.stringify({
      id: event.id,
      type: event.type,
      createdAt: event.createdAt,
      data: event.payload,
    });
    const result = await this.send(endpoint.url, body, {
      'content-type': 'application/json',
      'user-agent': 'Hookline/0.1',
      [SIGNATURE_HEADER]: signPayload(endpoint.secret, body),
      'hookline-event-id': event.id,
      'hookline-delivery-id': delivery.id,
      'hookline-attempt': String(attempt),
    });

    const succeeded =
      result.statusCode !== null && result.statusCode >= 200 && result.statusCode < 300;
    const willRetry = !succeeded && isRetryable(result.statusCode) && attempt < this.maxAttempts;
    const delay = willRetry ? retryDelayMs(attempt) : 0;

    await this.prisma.$transaction([
      this.prisma.deliveryAttempt.create({
        data: {
          deliveryId: delivery.id,
          attempt,
          statusCode: result.statusCode,
          durationMs: result.durationMs,
          error: result.error,
          responseBody: result.responseBody,
        },
      }),
      this.prisma.delivery.update({
        where: { id: delivery.id },
        data: {
          attemptCount: attempt,
          lastStatusCode: result.statusCode,
          lastError: result.error,
          status: succeeded ? 'SUCCEEDED' : willRetry ? 'PENDING' : 'FAILED',
          nextAttemptAt: willRetry ? new Date(Date.now() + delay) : null,
        },
      }),
    ]);

    if (result.statusCode === 410) {
      // Subscriber explicitly told us to stop
      await this.prisma.endpoint.update({ where: { id: endpoint.id }, data: { active: false } });
      this.logger.warn(`Endpoint ${endpoint.id} returned 410 Gone; disabled it`);
    }

    if (willRetry) {
      await this.queue.add(
        'deliver',
        { deliveryId: delivery.id },
        { delay, jobId: `${delivery.id}-${attempt + 1}` },
      );
    }

    this.logger.log(
      `delivery=${delivery.id} attempt=${attempt} status=${result.statusCode ?? 'ERR'} ` +
        `${succeeded ? 'ok' : willRetry ? `retry in ${Math.round(delay / 1000)}s` : 'gave up'}`,
    );
  }

  private async send(url: string, body: string, headers: Record<string, string>) {
    const started = Date.now();
    try {
      if (!this.allowPrivate) await assertPublicUrl(url);
      const res = await fetch(url, {
        method: 'POST',
        body,
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const text = await res.text().catch(() => '');
      return {
        statusCode: res.status,
        durationMs: Date.now() - started,
        error: res.ok ? null : `HTTP ${res.status}`,
        responseBody: text.slice(0, MAX_STORED_RESPONSE),
      };
    } catch (err) {
      const e = err as Error;
      const error =
        e.name === 'TimeoutError'
          ? `Timed out after ${this.timeoutMs}ms`
          : String(e.cause ?? e.message);
      return { statusCode: null, durationMs: Date.now() - started, error, responseBody: null };
    }
  }
}
