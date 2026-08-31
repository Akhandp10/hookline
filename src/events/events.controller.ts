import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiHeader,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiKeyOrJwtGuard } from '../api-keys/api-key-or-jwt.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { CreateEventDto } from './event.dto';
import { EventsService } from './events.service';

@ApiTags('events')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('events')
@UseGuards(ApiKeyOrJwtGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Repeat requests with the same key return the original event',
  })
  @ApiConflictResponse({
    description: 'The Idempotency-Key was already used with a different tenantId',
  })
  async publish(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateEventDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (
      idempotencyKey !== undefined &&
      (idempotencyKey.length < 1 || idempotencyKey.length > 255)
    ) {
      throw new BadRequestException('Idempotency-Key must be 1-255 characters');
    }
    const { event, replayed } = await this.events.publish(user.id, dto, idempotencyKey);
    // 202 for a newly accepted event, 200 when returning a previously accepted one
    res.status(replayed ? 200 : 202);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return event;
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    return this.events.list(user.id, limit);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.events.get(user.id, id);
  }
}
