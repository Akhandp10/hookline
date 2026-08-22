import { InjectQueue } from '@nestjs/bullmq';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DeliveryStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { DELIVERY_QUEUE, DeliveryJob } from './delivery.queue';

const roundOrNull = (n: number | null | undefined) => (n == null ? null : Math.round(n));

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
  ) {}

  /** Cursor-paginated, newest first. */
  async listForEndpoint(
    userId: string,
    endpointId: string,
    opts: { status?: DeliveryStatus; cursor?: string; limit: number },
  ) {
    await this.assertEndpointOwner(userId, endpointId);
    const take = Math.min(Math.max(opts.limit, 1), 100);
    const items = await this.prisma.delivery.findMany({
      where: { endpointId, status: opts.status },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(opts.cursor && { cursor: { id: opts.cursor }, skip: 1 }),
      include: { event: { select: { id: true, type: true } } },
    });
    const hasMore = items.length > take;
    const page = hasMore ? items.slice(0, take) : items;
    return { data: page, nextCursor: hasMore ? page[page.length - 1].id : null };
  }

  async get(userId: string, id: string) {
    const delivery = await this.prisma.delivery.findFirst({
      where: { id, endpoint: { userId } },
      include: {
        event: true,
        endpoint: { select: { id: true, url: true, active: true } },
        attempts: { orderBy: { attempt: 'asc' } },
      },
    });
    if (!delivery) throw new NotFoundException('Delivery not found');
    return delivery;
  }

  /** Re-queues a failed delivery for one more attempt; history is kept. */
  async replay(userId: string, id: string) {
    const delivery = await this.get(userId, id);
    if (delivery.status !== 'FAILED') {
      throw new ConflictException(
        `Only failed deliveries can be replayed (current: ${delivery.status})`,
      );
    }
    if (!delivery.endpoint.active) {
      throw new ConflictException('Endpoint is disabled; re-enable it before replaying');
    }
    await this.prisma.delivery.update({
      where: { id },
      data: { status: 'PENDING', nextAttemptAt: new Date() },
    });
    await this.queue.add('deliver', { deliveryId: id }, { jobId: `${id}-replay-${Date.now()}` });
    return { id, status: 'PENDING' as const };
  }

  /** Success rate and latency over a trailing window. */
  async stats(userId: string, endpointId: string, hours = 24) {
    await this.assertEndpointOwner(userId, endpointId);
    const since = new Date(Date.now() - hours * 3600_000);
    const [byStatus, latency] = await Promise.all([
      this.prisma.delivery.groupBy({
        by: ['status'],
        where: { endpointId, createdAt: { gte: since } },
        _count: true,
      }),
      this.prisma.$queryRaw<{ p50: number | null; p95: number | null; attempts: bigint }[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY a."durationMs") AS p50,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY a."durationMs") AS p95,
               count(*) AS attempts
        FROM "DeliveryAttempt" a JOIN "Delivery" d ON d.id = a."deliveryId"
        WHERE d."endpointId" = ${endpointId} AND a."createdAt" >= ${since}`,
    ]);
    const counts = { PENDING: 0, SUCCEEDED: 0, FAILED: 0 };
    for (const row of byStatus) counts[row.status] = row._count;
    const settled = counts.SUCCEEDED + counts.FAILED;
    return {
      windowHours: hours,
      deliveries: counts,
      successRate: settled ? Number((counts.SUCCEEDED / settled).toFixed(4)) : null,
      attempts: Number(latency[0]?.attempts ?? 0),
      latencyMs: { p50: roundOrNull(latency[0]?.p50), p95: roundOrNull(latency[0]?.p95) },
    };
  }

  private async assertEndpointOwner(userId: string, endpointId: string) {
    const found = await this.prisma.endpoint.count({ where: { id: endpointId, userId } });
    if (!found) throw new NotFoundException('Endpoint not found');
  }
}
