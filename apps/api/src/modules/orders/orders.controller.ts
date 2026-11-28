import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { OrdersService } from './orders.service';
const uuid=z.string().uuid();
const createSchema=z.object({
 outletId:uuid,priceListId:uuid,orderType:z.enum(['dine_in','takeaway','delivery']),
 placeOfSupplyStateCode:z.string().regex(/^[0-9]{2}$/),placeOfSupplyBasis:z.enum(['accountant_confirmed','merchant_confirmed']),
 tableLabel:z.string().trim().max(40).optional(),customerName:z.string().trim().max(180).optional(),customerPhone:z.string().trim().max(24).optional(),notes:z.string().trim().max(1000).optional(),
 lines:z.array(z.object({productId:uuid,variantId:uuid.nullable().optional(),quantity:z.number().positive().max(100000).multipleOf(0.0001),notes:z.string().trim().max(500).optional()})).min(1).max(200),
}).strict();
const paymentSchema=z.object({outletId:uuid,method:z.enum(['cash','upi','card','bank_transfer','other']),amount:z.number().positive().max(100000000),reference:z.string().trim().max(180).optional()}).strict();
@Controller('orders')
@UseGuards(AccessTokenGuard)
export class OrdersController {
 constructor(private readonly orders:OrdersService){}
 private principal(req:Request&{user?:AccessClaims}){if(!req.user)throw new BadRequestException('Authenticated principal missing');return req.user;}
 private id(v:string,field:string){const p=uuid.safeParse(v);if(!p.success)throw new BadRequestException({code:'INVALID_ID',field});return p.data;}
 @Post() create(@Req() req:Request&{user?:AccessClaims},@Headers('idempotency-key') key:string,@Body() body:unknown){if(!key||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');const p=createSchema.safeParse(body);if(!p.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:p.error.issues});return this.orders.create(this.principal(req),{...p.data,idempotencyKey:key});}
 @Get(':orderId') detail(@Req() req:Request&{user?:AccessClaims},@Param('orderId') orderId:string){return this.orders.detail(this.principal(req),this.id(orderId,'orderId'));}
 @Get() list(@Req() req:Request&{user?:AccessClaims},@Query('outletId') outletId:string){return this.orders.list(this.principal(req),this.id(outletId,'outletId'));}
 @Patch(':orderId/status') status(@Req() req:Request&{user?:AccessClaims},@Param('orderId') orderId:string,@Body() body:unknown){const schema=z.object({status:z.enum(['preparing','ready','served','completed','cancelled'])}).strict();const p=schema.safeParse(body);if(!p.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:p.error.issues});return this.orders.updateStatus(this.principal(req),this.id(orderId,'orderId'),p.data.status);}
 @Post(':orderId/payments') payment(@Req() req:Request&{user?:AccessClaims},@Param('orderId') orderId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){if(!key||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');const p=paymentSchema.safeParse(body);if(!p.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:p.error.issues});return this.orders.recordPayment(this.principal(req),this.id(orderId,'orderId'),{...p.data,idempotencyKey:key});}
}
