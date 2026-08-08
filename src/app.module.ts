import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { EndpointsModule } from './endpoints/endpoints.module';
import { validateEnv } from './config/env.validation';
import { HealthController } from './health.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }), PrismaModule, AuthModule, ApiKeysModule, EndpointsModule],
  controllers: [HealthController],
})
export class AppModule {}
