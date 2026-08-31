import { InjectQueue } from '@nestjs/bullmq';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { DELIVERY_QUEUE, DeliveryJob } from '../deliveries/delivery.queue';
import { matchesEventType } from '../endpoints/event-matcher';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEventDto } from './event.dto';

const DELIVERY_SUMMARY = {
  deliveries: { select: { id: true, endpointId: true, status: true } },
} as const;

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
  ) {}

  /** Returns `{ event, replayed }`; `replayed` is true when the idempotency key was seen before. */
  async publish(userId: string, dto: CreateEventDto, idempotencyKey?: string) {
    // Must be null, not undefined: Prisma ignores undefined filters, which would match every tenant
    const tenantId = dto.tenantId ?? null;

    if (idempotencyKey) {
      const existing = await this.findReplay(userId, tenantId, idempotencyKey);
      if (existing) return { event: existing, replayed: true };
    }

    const endpoints = await this.prisma.endpoint.findMany({
      where: { userId, tenantId, active: true },
      select: { id: true, eventTypes: true },
    });
    const targets = endpoints.filter((e) => matchesEventType(e.eventTypes, dto.type));

    // Event and its deliveries are written atomically; enqueueing happens after commit
    let event;
    try {
      event = await this.prisma.$transaction(async (tx) => {
        const created = await tx.event.create({
          data: {
            userId,
            tenantId,
            type: dto.type,
            payload: dto.payload as Prisma.InputJsonValue,
            idempotencyKey,
          },
        });
        await tx.delivery.createMany({
          data: targets.map((t) => ({ eventId: created.id, endpointId: t.id })),
        });
        return tx.event.findUniqueOrThrow({
          where: { id: created.id },
          include: DELIVERY_SUMMARY,
        });
      });
    } catch (err) {
      // Two concurrent requests with the same key: the loser returns the winner's event
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return {
          event: (await this.findReplay(userId, tenantId, idempotencyKey))!,
          replayed: true,
        };
      }
      throw err;
    }

    await this.queue.addBulk(
      event.deliveries.map((d) => ({
        name: 'deliver',
        data: { deliveryId: d.id },
        opts: { jobId: `${d.id}-1` },
      })),
    );
    return { event, replayed: false };
  }

  /** The event already published with this key, or null. Never returns another tenant's event. */
  private async findReplay(userId: string, tenantId: string | null, idempotencyKey: string) {
    const event = await this.prisma.event.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      include: DELIVERY_SUMMARY,
    });
    if (event && event.tenantId !== tenantId) {
      throw new ConflictException('Idempotency-Key was already used with a different tenantId');
    }
    return event;
  }

  list(userId: string, limit = 50) {
    return this.prisma.event.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 200),
      include: { _count: { select: { deliveries: true } } },
    });
  }

  async get(userId: string, id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, userId },
      include: { deliveries: { include: { attempts: { orderBy: { attempt: 'asc' } } } } },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
