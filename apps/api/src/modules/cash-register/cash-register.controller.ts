import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { CashRegisterService } from './cash-register.service';

const uuid=z.string().uuid();
// Cash amounts are persisted to two decimal places. Reject excess precision rather
// than silently rounding a user's entered amount during the service's toFixed(2).
const money=z.number().finite().refine(value=>{
  const paise=Math.round(value*100);
  return Math.abs(value*100-paise)<1e-7;
},{message:'Cash amounts must have at most two decimal places'});
@Controller('cash-register')
@UseGuards(AccessTokenGuard)
export class CashRegisterController {
  constructor(private readonly cash:CashRegisterService){}
  private principal(req:Request&{user?:AccessClaims}){if(!req.user)throw new BadRequestException('Authenticated principal missing');return req.user;}
  private outlet(v:string){const r=uuid.safeParse(v);if(!r.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});return r.data;}
  @Get(':outletId/sessions') history(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Query('limit') limit='20'){const parsed=Number(limit);if(!Number.isInteger(parsed)||parsed<1||parsed>100)throw new BadRequestException({code:'VALIDATION_ERROR',field:'limit',message:'Limit must be an integer between 1 and 100'});return this.cash.history(this.principal(req),this.outlet(outletId),parsed);}
  @Get(':outletId/current') current(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string){return this.cash.current(this.principal(req),this.outlet(outletId));}
  @Post(':outletId/open') open(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Body() body:unknown){const s=z.object({openingFloat:money.min(0).max(100000000),note:z.string().trim().max(500).optional()}).strict().safeParse(body);if(!s.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:s.error.issues});return this.cash.open(this.principal(req),{...s.data,outletId:this.outlet(outletId)});}
  @Post(':outletId/movements') movement(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Body() body:unknown){const s=z.object({type:z.enum(['cash_in','cash_out']),amount:money.positive().max(100000000),reason:z.string().trim().min(2).max(180),reference:z.string().trim().max(180).optional()}).strict().safeParse(body);if(!s.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:s.error.issues});return this.cash.movement(this.principal(req),{...s.data,outletId:this.outlet(outletId)});}
  @Post(':outletId/close') close(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Body() body:unknown){const s=z.object({countedCash:money.min(0).max(100000000),note:z.string().trim().max(500).optional()}).strict().safeParse(body);if(!s.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:s.error.issues});return this.cash.close(this.principal(req),{...s.data,outletId:this.outlet(outletId)});}
}
