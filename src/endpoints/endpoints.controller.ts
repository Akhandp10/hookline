import { ApiBearerAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyOrJwtGuard } from '../api-keys/api-key-or-jwt.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { CreateEndpointDto, UpdateEndpointDto } from './endpoint.dto';
import { EndpointsService } from './endpoints.service';

@ApiTags('endpoints')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('endpoints')
@UseGuards(ApiKeyOrJwtGuard)
export class EndpointsController {
  constructor(private readonly endpoints: EndpointsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateEndpointDto) {
    return this.endpoints.create(user.id, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.endpoints.list(user.id);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.endpoints.get(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEndpointDto,
  ) {
    return this.endpoints.update(user.id, id, dto);
  }

  @Post(':id/rotate-secret')
  rotate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.endpoints.rotateSecret(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.endpoints.remove(user.id, id);
  }
}
