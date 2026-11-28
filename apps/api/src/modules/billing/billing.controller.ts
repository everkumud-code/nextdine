import { BadRequestException, Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { BillingService } from './billing.service';

const uuid = z.string().uuid();
const invoiceDraftSchema = z.object({
  outletId: uuid,
  priceListId: uuid,
  customer: z.object({
    name: z.string().trim().min(1).max(180),
    gstin: z.string().trim().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).nullable().optional(),
    billingAddress: z.record(z.unknown()).default({}),
    billingStateCode: z.string().regex(/^[0-9]{2}$/),
  }),
  // Must be determined for the transaction by the merchant/accountant.
  // Do not infer this from the billing address for every supply type.
  placeOfSupply: z.object({
    stateCode: z.string().regex(/^[0-9]{2}$/),
    basis: z.enum(['accountant_confirmed','merchant_confirmed']),
  }),
  lines: z.array(z.object({
    productId: uuid,
    variantId: uuid.nullable().optional(),
    quantity: z.number().finite().positive().max(100000).multipleOf(0.0001),
  })).min(1).max(200),
}).strict();

@Controller('billing')
@UseGuards(AccessTokenGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  private principal(req: Request & { user?: AccessClaims }): AccessClaims {
    if (!req.user) throw new BadRequestException('Authenticated principal missing');
    return req.user;
  }

  private id(value: string, field: string): string {
    const parsed = uuid.safeParse(value);
    if (!parsed.success) throw new BadRequestException({ code: 'INVALID_ID', field });
    return parsed.data;
  }

  @Post('invoices')
  createDraft(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) {
    const parsed = invoiceDraftSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    return this.billing.createDraft(this.principal(req), parsed.data);
  }

  @Post('invoices/:invoiceId/issue')
  issue(@Req() req: Request & { user?: AccessClaims }, @Param('invoiceId') invoiceId: string) {
    return this.billing.issue(this.principal(req), this.id(invoiceId, 'invoiceId'));
  }

  @Get('invoices/:invoiceId')
  get(@Req() req: Request & { user?: AccessClaims }, @Param('invoiceId') invoiceId: string) {
    return this.billing.get(this.principal(req), this.id(invoiceId, 'invoiceId'));
  }
}
