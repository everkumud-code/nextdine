import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { OrdersService } from './orders.service';
const uuid=z.string().uuid();
@Controller('kitchen')
@UseGuards(AccessTokenGuard)
export class KitchenController {
 constructor(private readonly orders:OrdersService){}
 private principal(req:Request&{user?:AccessClaims}){if(!req.user)throw new BadRequestException('Authenticated principal missing');return req.user;}
 @Get('tickets') queue(@Req() req:Request&{user?:AccessClaims},@Query('outletId') outletId:string){const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});return this.orders.kitchenQueue(this.principal(req),id.data);}
 @Patch('tickets/:ticketId/status') status(@Req() req:Request&{user?:AccessClaims},@Param('ticketId') ticketId:string,@Body() body:unknown){const id=uuid.safeParse(ticketId);const parsed=z.object({status:z.enum(['preparing','ready','served','cancelled'])}).strict().safeParse(body);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'ticketId'});if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});return this.orders.updateKitchenStatus(this.principal(req),id.data,parsed.data.status);}
}
