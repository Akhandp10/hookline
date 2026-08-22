import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';

class EnvironmentVariables {
  @IsOptional() @IsInt() PORT: number = 3000;
  @IsString() @IsNotEmpty() DATABASE_URL: string;
  @IsString() REDIS_HOST: string = 'localhost';
  @IsInt() REDIS_PORT: number = 6379;
  @IsString() @IsNotEmpty() JWT_SECRET: string;
  @IsString() JWT_EXPIRES_IN: string = '1h';
  @IsInt() @Min(1) @Max(20) DELIVERY_MAX_ATTEMPTS: number = 6;
  @IsInt() @Min(1000) DELIVERY_TIMEOUT_MS: number = 10000;
  /** Allow delivering to localhost/private networks. Only enable for local development. */
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  ALLOW_PRIVATE_ENDPOINTS: boolean = false;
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
