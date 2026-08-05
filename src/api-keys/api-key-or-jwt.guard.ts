import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AuthUser } from '../common/current-user.decorator';
import { ApiKeysService } from './api-keys.service';

/** Accepts either an `X-Api-Key` header (server-to-server) or a Bearer JWT. */
@Injectable()
export class ApiKeyOrJwtGuard implements CanActivate {
  constructor(
    private readonly keys: ApiKeysService,
    private readonly jwtGuard: JwtAuthGuard,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const apiKey = req.headers['x-api-key'];
    if (typeof apiKey === 'string' && apiKey) {
      const userId = await this.keys.resolve(apiKey);
      if (!userId) throw new UnauthorizedException('Invalid API key');
      req.user = { id: userId, via: 'api-key' } satisfies AuthUser;
      return true;
    }
    return this.jwtGuard.canActivate(ctx);
  }
}
