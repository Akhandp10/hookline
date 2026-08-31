import { IsObject, IsOptional, IsString, Length, Matches } from 'class-validator';

export class CreateEventDto {
  @IsString()
  @Length(1, 100)
  @Matches(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/, { message: 'type must look like "resource.action"' })
  type: string;

  @IsObject()
  payload: Record<string, unknown>;

  /** Deliver only to endpoints with this tenantId. Omit to deliver only to endpoints without one. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  tenantId?: string;
}
