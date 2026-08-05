import { Global, Module } from '@nestjs/common';
import { ApiKeyOrJwtGuard } from './api-key-or-jwt.guard';
import { ApiKeysController } from './api-keys.controller';
import { ApiKeysService } from './api-keys.service';

@Global()
@Module({
  controllers: [ApiKeysController],
  providers: [ApiKeysService, ApiKeyOrJwtGuard],
  exports: [ApiKeysService, ApiKeyOrJwtGuard],
})
export class ApiKeysModule {}
