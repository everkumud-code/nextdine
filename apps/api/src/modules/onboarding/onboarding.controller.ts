import { BadRequestException, Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { OnboardingService } from './onboarding.service';

const outletSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(2).max(20).regex(/^[a-zA-Z0-9_-]+$/).transform(v => v.toUpperCase()),
  timezone: z.string().trim().min(3).max(64).default('Asia/Kolkata'),
  currency: z.string().trim().length(3).default('INR').transform(v => v.toUpperCase()),
});

@Controller('onboarding')
@UseGuards(AccessTokenGuard)
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  private principal(request: Request & { user?: AccessClaims }): AccessClaims {
    if (!request.user) throw new BadRequestException('Authenticated principal missing');
    return request.user;
  }

  @Get('outlets')
  listOutlets(@Req() request: Request & { user?: AccessClaims }) {
    return this.onboarding.listOutlets(this.principal(request));
  }

  @Post('outlets')
  createOutlet(@Req() request: Request & { user?: AccessClaims }, @Body() body: unknown) {
    const parsed = outletSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    return this.onboarding.createOutlet(this.principal(request), parsed.data);
  }
}
