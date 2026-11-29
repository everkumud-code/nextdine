import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { OnboardingService } from './onboarding.service';

const uuidSchema = z.string().uuid();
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

  @Get('staff')
  listStaff(@Req() request: Request & { user?: AccessClaims }) {
    return this.onboarding.listStaff(this.principal(request));
  }

  @Post('staff/:membershipId/outlets/:outletId')
  assignStaffOutlet(
    @Req() request: Request & { user?: AccessClaims },
    @Param('membershipId') membershipId: string,
    @Param('outletId') outletId: string,
  ) {
    const membership = uuidSchema.safeParse(membershipId);
    const outlet = uuidSchema.safeParse(outletId);
    if (!membership.success || !outlet.success) throw new BadRequestException({ code: 'INVALID_ID' });
    return this.onboarding.assignStaffOutlet(this.principal(request), membership.data, outlet.data);
  }

  @Delete('staff/:membershipId/outlets/:outletId')
  removeStaffOutlet(
    @Req() request: Request & { user?: AccessClaims },
    @Param('membershipId') membershipId: string,
    @Param('outletId') outletId: string,
  ) {
    const membership = uuidSchema.safeParse(membershipId);
    const outlet = uuidSchema.safeParse(outletId);
    if (!membership.success || !outlet.success) throw new BadRequestException({ code: 'INVALID_ID' });
    return this.onboarding.removeStaffOutlet(this.principal(request), membership.data, outlet.data);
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
