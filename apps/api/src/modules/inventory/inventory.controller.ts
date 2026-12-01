import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { InventoryService } from './inventory.service';
const uuid=z.string().uuid();
const movementSchema=z.object({
  productId:uuid,variantId:uuid.nullable().optional(),
  type:z.enum(['opening','adjustment_in','adjustment_out','wastage','return_in','return_out']),
  quantity:z.number().finite().positive().max(100000000).multipleOf(0.0001),
  unitCost:z.number().finite().min(0).max(100000000).nullable().optional(),
  reason:z.string().trim().min(2).max(180),reference:z.string().trim().max(180).optional(),
}).strict();
@Controller('inventory')
@UseGuards(AccessTokenGuard)
export class InventoryController {
  constructor(private readonly inventory:InventoryService){}
  private principal(req:Request&{user?:AccessClaims}){if(!req.user)throw new BadRequestException('Authenticated principal missing');return req.user;}
  private id(value:string){const result=uuid.safeParse(value);if(!result.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});return result.data;}
  @Get(':outletId/stock') stock(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Query('search') search?:string){return this.inventory.stock(this.principal(req),this.id(outletId),search?.trim().slice(0,100)||null);}
  @Post(':outletId/movements') movement(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
    if(!key||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');
    const parsed=movementSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
    return this.inventory.recordMovement(this.principal(req),{...parsed.data,outletId:this.id(outletId),idempotencyKey:key});
  }
}
