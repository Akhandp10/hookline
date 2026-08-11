import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { DELIVERY_QUEUE, DeliveryJob } from '../deliveries/delivery.queue';
import { matchesEventType } from '../endpoints/event-matcher';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEventDto } from './event.dto';

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue<DeliveryJob>,
  ) {}

  async publish(userId: string, dto: CreateEventDto) {
    const endpoints = await this.prisma.endpoint.findMany({
      where: { userId, active: true },
      select: { id: true, eventTypes: true },
    });
    const targets = endpoints.filter((e) => matchesEventType(e.eventTypes, dto.type));

    // Event and its deliveries are written atomically; enqueueing happens after commit
    const event = await this.prisma.$transaction(async (tx) => {
      const created = await tx.event.create({
        data: { userId, type: dto.type, payload: dto.payload as Prisma.InputJsonValue },
      });
      await tx.delivery.createMany({
        data: targets.map((t) => ({ eventId: created.id, endpointId: t.id })),
      });
      return tx.event.findUniqueOrThrow({
        where: { id: created.id },
        include: { deliveries: { select: { id: true, endpointId: true, status: true } } },
      });
    });

    await this.queue.addBulk(
      event.deliveries.map((d) => ({ name: 'deliver', data: { deliveryId: d.id }, opts: { jobId: `${d.id}-1` } })),
    );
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
