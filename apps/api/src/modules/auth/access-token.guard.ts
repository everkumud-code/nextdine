import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { verify } from 'jsonwebtoken';
import type { Request } from 'express';
import type { AccessClaims } from './auth.types';

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: AccessClaims }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Access token required');
    try {
      const claims = verify(header.slice(7), this.config.getOrThrow<string>('JWT_ACCESS_SECRET'), {
        algorithms: ['HS256'], issuer: 'nextdine-api', audience: 'nextdine-app',
      }) as AccessClaims;
      if (!claims.sub || !claims.tenantId || !claims.membershipId) throw new Error('Invalid claims');
      request.user = claims;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
