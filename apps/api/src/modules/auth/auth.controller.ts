import { BadRequestException, Body, Controller, Get, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { AccessTokenGuard } from './access-token.guard';
import type { AccessClaims } from './auth.types';

const registerSchema = z.object({
  email: z.string().email().max(254).transform(v => v.trim().toLowerCase()),
  password: z.string().min(12).max(128),
  fullName: z.string().trim().min(2).max(120),
  restaurantName: z.string().trim().min(2).max(160),
  outletName: z.string().trim().min(2).max(160).optional(),
});
const loginSchema = z.object({
  email: z.string().email().max(254).transform(v => v.trim().toLowerCase()),
  password: z.string().min(1).max(128),
});
const refreshSchema = z.object({ refreshToken: z.string().min(40).max(512) });
const tenantSchema = z.object({ tenantId: z.string().uuid() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: result.error.issues });
  return result.data;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: unknown) {
    return this.auth.register(parse(registerSchema, body));
  }

  @Post('login')
  login(@Body() body: unknown) {
    const input = parse(loginSchema, body);
    return this.auth.login(input.email, input.password);
  }

  @Get('tenants')
  @UseGuards(AccessTokenGuard)
  tenants(@Req() request: Request & { user?: AccessClaims }) {
    if (!request.user) throw new UnauthorizedException();
    return this.auth.listTenants(request.user.sub);
  }

  @Post('switch-tenant')
  @UseGuards(AccessTokenGuard)
  switchTenant(@Req() request: Request & { user?: AccessClaims }, @Body() body: unknown) {
    if (!request.user) throw new UnauthorizedException();
    const input = parse(tenantSchema, body);
    return this.auth.switchTenant(request.user.sub, input.tenantId);
  }

  @Post('refresh')
  refresh(@Body() body: unknown) {
    return this.auth.refresh(parse(refreshSchema, body).refreshToken);
  }

  @Post('logout')
  logout(@Body() body: unknown) {
    return this.auth.logout(parse(refreshSchema, body).refreshToken);
  }

  @Get('me')
  @UseGuards(AccessTokenGuard)
  me(@Req() request: Request & { user?: AccessClaims }) {
    if (!request.user) throw new UnauthorizedException();
    return {
      userId: request.user.sub,
      tenantId: request.user.tenantId,
      membershipId: request.user.membershipId,
      role: request.user.role,
    };
  }
}
