import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Queue } from 'bullmq';
import { DELIVERY_QUEUE } from './deliveries/delivery.queue';
import { PrismaService } from './prisma/prisma.service';

const withTimeout = <T>(p: Promise<T>, ms = 2000) =>
  Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DELIVERY_QUEUE) private readonly queue: Queue,
  ) {}

  /** Liveness: the process is up. */
  @Get()
  live() {
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  }

  /** Readiness: dependencies are reachable. Also reports queue depth. */
  @Get('ready')
  async ready() {
    const [db, redis] = await Promise.allSettled([
      withTimeout(this.prisma.$queryRaw`SELECT 1`),
      // Reading job counts round-trips to Redis, so it doubles as the Redis check
      withTimeout(this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed')),
    ]);
    const checks = { database: db.status === 'fulfilled', redis: redis.status === 'fulfilled' };
    if (redis.status !== 'fulfilled' || !checks.database) {
      throw new ServiceUnavailableException({ status: 'unavailable', checks });
    }
    return { status: 'ok', checks, queue: redis.value };
  }
}
