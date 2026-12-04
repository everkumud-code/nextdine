import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { PurchasesService } from './purchases.service';
import { isoCalendarDate, isCalendarDateOnOrAfter } from './purchases.validation';

const uuid=z.string().uuid();
const principal=(req:Request&{user?:AccessClaims})=>{if(!req.user)throw new BadRequestException('Authenticated principal missing');return req.user;};
const purchaseOrderSchema=z.object({
 vendorId:uuid,orderDate:isoCalendarDate,expectedDate:isoCalendarDate.nullable().optional(),
 notes:z.string().trim().max(1000).optional(),
 items:z.array(z.object({productId:uuid,variantId:uuid.nullable().optional(),quantity:z.number().finite().positive().max(100000000).multipleOf(0.0001),unitCost:z.number().finite().min(0).max(100000000).multipleOf(0.0001),taxRate:z.number().finite().min(0).max(100).multipleOf(0.001).default(0)}).strict()).min(1).max(200)
}).strict().superRefine((value,ctx)=>{
 if(value.expectedDate && !isCalendarDateOnOrAfter(value.expectedDate,value.orderDate)){
  ctx.addIssue({code:z.ZodIssueCode.custom,path:['expectedDate'],message:'Expected date cannot be earlier than the order date'});
 }
});
const vendorSchema=z.object({
 name:z.string().trim().min(2).max(180),legalName:z.string().trim().max(180).nullable().optional(),
 gstin:z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).nullable().optional(),
 phone:z.string().trim().max(32).nullable().optional(),email:z.string().trim().email().max(254).nullable().optional(),
 contactPerson:z.string().trim().max(120).nullable().optional(),paymentTermsDays:z.number().int().min(0).max(365).default(0),
 openingBalance:z.number().finite().min(0).max(100000000).multipleOf(0.01).default(0),
 openingBalanceType:z.enum(['payable','advance']).default('payable')
}).strict();
const receiptSchema=z.object({
 vendorId:uuid,supplierInvoiceNumber:z.string().trim().min(1).max(80),
 supplierInvoiceDate:isoCalendarDate,receivedDate:isoCalendarDate.optional(),
 notes:z.string().trim().max(1000).optional(),
 items:z.array(z.object({productId:uuid,variantId:uuid.nullable().optional(),purchaseOrderItemId:uuid.optional(),quantity:z.number().finite().positive().max(100000000).multipleOf(0.0001),unitCost:z.number().finite().min(0).max(100000000).multipleOf(0.0001),taxRate:z.number().finite().min(0).max(100).multipleOf(0.001).default(0)}).strict()).min(1).max(200)
}).strict().superRefine((value,ctx)=>{
 if(value.receivedDate && !isCalendarDateOnOrAfter(value.receivedDate,value.supplierInvoiceDate)){
  ctx.addIssue({code:z.ZodIssueCode.custom,path:['receivedDate'],message:'Received date cannot be earlier than the supplier invoice date'});
 }
});
const supplierReturnSchema=z.object({
 vendorId:uuid,creditNoteNumber:z.string().trim().min(1).max(80),
 returnDate:isoCalendarDate.optional(),
 notes:z.string().trim().max(1000).optional(),
 items:z.array(z.object({purchaseReceiptItemId:uuid,quantity:z.number().finite().positive().max(100000000).multipleOf(0.0001)}).strict()).min(1).max(200)
}).strict();
const paymentSchema=z.object({
 vendorId:uuid,paymentDate:isoCalendarDate.optional(),
 method:z.enum(['cash','upi','card','bank_transfer','cheque','other']),
 amount:z.number().finite().positive().max(100000000).multipleOf(0.01),
 reference:z.string().trim().max(180).optional(),notes:z.string().trim().max(1000).optional()
}).strict();

@Controller('vendors')
@UseGuards(AccessTokenGuard)
export class VendorsController{
 constructor(private readonly purchases:PurchasesService){}
 @Get() list(@Req() req:Request&{user?:AccessClaims}){return this.purchases.listVendors(principal(req));}
 @Get(':vendorId/ledger') ledger(@Req() req:Request&{user?:AccessClaims},@Param('vendorId') vendorId:string){const id=uuid.safeParse(vendorId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'vendorId'});return this.purchases.vendorLedger(principal(req),id.data);}
 @Post() create(@Req() req:Request&{user?:AccessClaims},@Body() body:unknown){
  const parsed=vendorSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  return this.purchases.createVendor(principal(req),parsed.data);
 }
}

@Controller('purchases')
@UseGuards(AccessTokenGuard)
export class PurchasesController{
 constructor(private readonly purchases:PurchasesService){}

 @Get(':outletId/orders')
 listOrders(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  return this.purchases.listPurchaseOrders(principal(req),id.data);
 }
 @Post(':outletId/orders')
 createOrder(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  if(!key?.trim()||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');
  const parsed=purchaseOrderSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  return this.purchases.createPurchaseOrder(principal(req),id.data,{...parsed.data,idempotencyKey:key.trim()});
 }
 @Post(':outletId/orders/:orderId/submit')
 submitOrder(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('orderId') orderId:string){
  const a=uuid.safeParse(outletId),b=uuid.safeParse(orderId);if(!a.success||!b.success)throw new BadRequestException({code:'INVALID_ID'});
  return this.purchases.transitionPurchaseOrder(principal(req),a.data,b.data,'submit');
 }
 @Post(':outletId/orders/:orderId/approve')
 approveOrder(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('orderId') orderId:string){
  const a=uuid.safeParse(outletId),b=uuid.safeParse(orderId);if(!a.success||!b.success)throw new BadRequestException({code:'INVALID_ID'});
  return this.purchases.transitionPurchaseOrder(principal(req),a.data,b.data,'approve');
 }
 @Post(':outletId/orders/:orderId/cancel')
 cancelOrder(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('orderId') orderId:string){
  const a=uuid.safeParse(outletId),b=uuid.safeParse(orderId);if(!a.success||!b.success)throw new BadRequestException({code:'INVALID_ID'});
  return this.purchases.transitionPurchaseOrder(principal(req),a.data,b.data,'cancel');
 }
 @Post(':outletId/orders/:orderId/reject')
 rejectOrder(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('orderId') orderId:string,@Body() body:unknown){
  const a=uuid.safeParse(outletId),b=uuid.safeParse(orderId);if(!a.success||!b.success)throw new BadRequestException({code:'INVALID_ID'});
  const parsed=z.object({reason:z.string().trim().min(3).max(500)}).strict().safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  return this.purchases.transitionPurchaseOrder(principal(req),a.data,b.data,'reject',parsed.data.reason);
 }
 @Get(':outletId/orders/approved-lines/:vendorId')
 receivableOrderLines(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('vendorId') vendorId:string){
  const outlet=uuid.safeParse(outletId),vendor=uuid.safeParse(vendorId);
  if(!outlet.success||!vendor.success)throw new BadRequestException({code:'INVALID_ID'});
  return this.purchases.listReceivablePurchaseOrderLines(principal(req),outlet.data,vendor.data);
 }
 @Get(':outletId/receipts') list(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  return this.purchases.listReceipts(principal(req),id.data);
 }
 @Post(':outletId/receipts') receive(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  if(!key?.trim()||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');
  const parsed=receiptSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  const linked=parsed.data.items.filter(x=>x.purchaseOrderItemId);
  if(new Set(linked.map(x=>x.purchaseOrderItemId)).size!==linked.length)throw new BadRequestException('Each purchase order line may appear only once per receipt');
  return this.purchases.receive(principal(req),id.data,{...parsed.data,receivedDate:parsed.data.receivedDate??new Date().toISOString().slice(0,10),idempotencyKey:key.trim()});
 }
 @Post(':outletId/payments') payment(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  if(!key?.trim()||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');
  const parsed=paymentSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  return this.purchases.recordPayment(principal(req),id.data,{...parsed.data,paymentDate:parsed.data.paymentDate??new Date().toISOString().slice(0,10),idempotencyKey:key.trim()});
 }
 @Get(':outletId/returns')
 listReturns(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  return this.purchases.listReturns(principal(req),id.data);
 }
 @Get(':outletId/returnable-items/:vendorId')
 returnableItems(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Param('vendorId') vendorId:string){
  const outlet=uuid.safeParse(outletId),vendor=uuid.safeParse(vendorId);
  if(!outlet.success||!vendor.success)throw new BadRequestException({code:'INVALID_ID'});
  return this.purchases.listReturnableItems(principal(req),outlet.data,vendor.data);
 }
 @Post(':outletId/returns')
 returnGoods(@Req() req:Request&{user?:AccessClaims},@Param('outletId') outletId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const id=uuid.safeParse(outletId);if(!id.success)throw new BadRequestException({code:'INVALID_ID',field:'outletId'});
  if(!key?.trim()||key.length>128)throw new BadRequestException('A valid Idempotency-Key header is required');
  const parsed=supplierReturnSchema.safeParse(body);if(!parsed.success)throw new BadRequestException({code:'VALIDATION_ERROR',issues:parsed.error.issues});
  if(new Set(parsed.data.items.map(x=>x.purchaseReceiptItemId)).size!==parsed.data.items.length)throw new BadRequestException('Each original purchase line may appear only once');
  return this.purchases.returnGoods(principal(req),id.data,{...parsed.data,returnDate:parsed.data.returnDate??new Date().toISOString().slice(0,10),idempotencyKey:key.trim()});
 }

}
