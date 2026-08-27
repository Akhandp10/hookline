import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'crypto';

/**
 * Rate-limits per API key or bearer token when present, falling back to IP.
 * Runs before route guards, so it keys on the raw credential (hashed) rather than the resolved user.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: {
    headers?: Record<string, unknown>;
    ip?: string;
  }): Promise<string> {
    const credential = req.headers?.['x-api-key'] ?? req.headers?.authorization;
    if (typeof credential === 'string' && credential) {
      return `cred:${createHash('sha256').update(credential).digest('hex').slice(0, 32)}`;
    }
    return `ip:${req.ip}`;
  }
}
