import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEndpointDto, UpdateEndpointDto } from './endpoint.dto';

const newSecret = () => `whsec_${randomBytes(24).toString('base64url')}`;
const PUBLIC_FIELDS = {
  id: true,
  url: true,
  description: true,
  tenantId: true,
  eventTypes: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class EndpointsService {
  constructor(private readonly prisma: PrismaService) {}

  create(userId: string, dto: CreateEndpointDto) {
    return this.prisma.endpoint.create({
      data: {
        userId,
        url: dto.url,
        description: dto.description,
        tenantId: dto.tenantId,
        eventTypes: dto.eventTypes ?? [],
        secret: newSecret(),
      },
      // Secret is returned on creation so the subscriber can verify signatures
      select: { ...PUBLIC_FIELDS, secret: true },
    });
  }

  list(userId: string) {
    return this.prisma.endpoint.findMany({
      where: { userId },
      select: PUBLIC_FIELDS,
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(userId: string, id: string) {
    const endpoint = await this.prisma.endpoint.findFirst({
      where: { id, userId },
      select: PUBLIC_FIELDS,
    });
    if (!endpoint) throw new NotFoundException('Endpoint not found');
    return endpoint;
  }

  async update(userId: string, id: string, dto: UpdateEndpointDto) {
    await this.get(userId, id);
    return this.prisma.endpoint.update({ where: { id }, data: dto, select: PUBLIC_FIELDS });
  }

  async rotateSecret(userId: string, id: string) {
    await this.get(userId, id);
    return this.prisma.endpoint.update({
      where: { id },
      data: { secret: newSecret() },
      select: { id: true, secret: true },
    });
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.endpoint.delete({ where: { id } });
  }
}
