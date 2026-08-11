import { Body, Controller, DefaultValuePipe, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiKeyOrJwtGuard } from '../api-keys/api-key-or-jwt.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { CreateEventDto } from './event.dto';
import { EventsService } from './events.service';

@Controller('events')
@UseGuards(ApiKeyOrJwtGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @HttpCode(202)
  publish(@CurrentUser() user: AuthUser, @Body() dto: CreateEventDto) {
    return this.events.publish(user.id, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number) {
    return this.events.list(user.id, limit);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.events.get(user.id, id);
  }
}
