import { plainToInstance } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';

class EnvironmentVariables {
  @IsOptional() @IsInt() PORT = 3000;
  @IsString() @IsNotEmpty() DATABASE_URL: string;
  @IsString() REDIS_HOST = 'localhost';
  @IsInt() REDIS_PORT = 6379;
  @IsString() @IsNotEmpty() JWT_SECRET: string;
  @IsString() JWT_EXPIRES_IN = '1h';
  @IsInt() @Min(1) @Max(20) DELIVERY_MAX_ATTEMPTS = 6;
  @IsInt() @Min(1000) DELIVERY_TIMEOUT_MS = 10000;
}

export function validateEnv(config: Record<string, unknown>) {
  const env = plainToInstance(EnvironmentVariables, config, { enableImplicitConversion: true });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length) {
    const details = errors.map((e) => Object.values(e.constraints ?? {}).join(', ')).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return env;
}
