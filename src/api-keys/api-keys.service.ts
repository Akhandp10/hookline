import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { generateApiKey, hashApiKey } from './api-key.util';

@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, name: string) {
    const { raw, hash, prefix } = generateApiKey();
    const key = await this.prisma.apiKey.create({
      data: { userId, name, prefix, keyHash: hash },
      select: { id: true, name: true, prefix: true, createdAt: true },
    });
    // The raw key is only ever returned here
    return { ...key, key: raw };
  }

  list(userId: string) {
    return this.prisma.apiKey.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        prefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revoke(userId: string, id: string) {
    const { count } = await this.prisma.apiKey.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!count) throw new NotFoundException('API key not found');
  }

  /** Returns the owning user id for an active key, or null. */
  async resolve(raw: string): Promise<string | null> {
    const key = await this.prisma.apiKey.findUnique({ where: { keyHash: hashApiKey(raw) } });
    if (!key || key.revokedAt) return null;
    // Fire-and-forget; a missed lastUsedAt update shouldn't fail the request
    this.prisma.apiKey
      .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
    return key.userId;
  }
}
