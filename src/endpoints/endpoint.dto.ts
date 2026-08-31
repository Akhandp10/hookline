import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
} from 'class-validator';

export class CreateEndpointDto {
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  url: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  description?: string;

  /** e.g. ["order.created", "order.*"]. Omit to receive every event. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(/^[a-z0-9_.]+(\.\*)?$|^\*$/, { each: true, message: 'invalid event type pattern' })
  eventTypes?: string[];

  /** Receive only events published with this tenantId. Omit to receive only events without one. Cannot be changed later. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  tenantId?: string;
}

export class UpdateEndpointDto {
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  url?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(/^[a-z0-9_.]+(\.\*)?$|^\*$/, { each: true, message: 'invalid event type pattern' })
  eventTypes?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
