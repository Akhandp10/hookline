import { ApiBearerAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import {
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { DeliveryStatus } from '@prisma/client';
import { ApiKeyOrJwtGuard } from '../api-keys/api-key-or-jwt.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DeliveriesService } from './deliveries.service';

@ApiTags('deliveries')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller()
@UseGuards(ApiKeyOrJwtGuard)
export class DeliveriesController {
  constructor(private readonly deliveries: DeliveriesService) {}

  @Get('endpoints/:endpointId/deliveries')
  list(
    @CurrentUser() user: AuthUser,
    @Param('endpointId', ParseUUIDPipe) endpointId: string,
    @Query('status', new ParseEnumPipe(DeliveryStatus, { optional: true })) status?: DeliveryStatus,
    @Query('cursor', new ParseUUIDPipe({ optional: true })) cursor?: string,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit = 25,
  ) {
    return this.deliveries.listForEndpoint(user.id, endpointId, { status, cursor, limit });
  }

  @Get('endpoints/:endpointId/stats')
  stats(
    @CurrentUser() user: AuthUser,
    @Param('endpointId', ParseUUIDPipe) endpointId: string,
    @Query('hours', new DefaultValuePipe(24), ParseIntPipe) hours: number,
  ) {
    return this.deliveries.stats(user.id, endpointId, Math.min(Math.max(hours, 1), 24 * 30));
  }

  @Get('deliveries/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.deliveries.get(user.id, id);
  }

  @Post('deliveries/:id/replay')
  @HttpCode(202)
  replay(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.deliveries.replay(user.id, id);
  }
}
