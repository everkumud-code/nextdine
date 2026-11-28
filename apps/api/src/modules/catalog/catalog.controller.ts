import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { CatalogService } from './catalog.service';

const uuid = z.string().uuid();
const schemas = {
  category: z.object({ name: z.string().trim().min(2).max(120), parentId: uuid.nullable().optional() }),
  unit: z.object({ code: z.string().trim().min(1).max(16).transform(v => v.toUpperCase()), name: z.string().trim().min(1).max(64), precisionScale: z.number().int().min(0).max(6).default(3) }),
  product: z.object({ name: z.string().trim().min(2).max(180), categoryId: uuid.nullable().optional(), baseUnitId: uuid.nullable().optional(), sku: z.string().trim().max(64).nullable().optional(), description: z.string().trim().max(2000).nullable().optional(), foodType: z.enum(['veg','non_veg','egg','other']).default('other'), hsnCode: z.string().trim().max(16).nullable().optional(), isInventoryTracked: z.boolean().default(false) }),
  variant: z.object({ name: z.string().trim().min(1).max(120), sku: z.string().trim().max(64).nullable().optional(), portionQuantity: z.number().positive().optional(), packQuantity: z.number().positive().optional(), packUnitId: uuid.nullable().optional() }),
  barcode: z.object({ barcode: z.string().trim().min(1).max(128), variantId: uuid.nullable().optional(), symbology: z.enum(['code128','ean13','ean8','upca','qr']).default('code128'), isPrimary: z.boolean().default(false) }),
  priceList: z.object({ name: z.string().trim().min(2).max(120), channel: z.enum(['pos','online','delivery','takeaway']).default('pos'), currency: z.string().trim().length(3).default('INR').transform(v => v.toUpperCase()) }),
  price: z.object({ productId: uuid, variantId: uuid.nullable().optional(), amount: z.number().finite().min(0), validFrom: z.string().datetime().optional(), validTo: z.string().datetime().nullable().optional() }),
  outletPriceList: z.object({ isDefault: z.boolean().default(false) }),
  discount: z.object({ productId: uuid, variantId: uuid.nullable().optional(), discountType: z.enum(['percentage','fixed']), discountValue: z.number().positive(), validFrom: z.string().datetime().optional(), validTo: z.string().datetime().nullable().optional() }),
};

@Controller('catalog')
@UseGuards(AccessTokenGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  private principal(req: Request & { user?: AccessClaims }): AccessClaims {
    if (!req.user) throw new BadRequestException('Authenticated principal missing');
    return req.user;
  }
  private parse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
    const result = schema.safeParse(body);
    if (!result.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: result.error.issues });
    return result.data as z.output<S>;
  }
  @Get('categories') categories(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listCategories(this.principal(req)); }
  @Post('categories') createCategory(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createCategory(this.principal(req), this.parse(schemas.category, body)); }
  @Get('units') units(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listUnits(this.principal(req)); }
  @Post('units') createUnit(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createUnit(this.principal(req), this.parse(schemas.unit, body)); }
  @Get('products') products(@Req() req: Request & { user?: AccessClaims }, @Query('search') search?: string) { return this.catalog.listProducts(this.principal(req), search?.trim().slice(0,100) || null); }
  @Post('products') createProduct(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createProduct(this.principal(req), this.parse(schemas.product, body)); }
  @Post('products/:productId/variants') createVariant(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string, @Body() body: unknown) { return this.catalog.createVariant(this.principal(req), id, this.parse(schemas.variant, body)); }
  @Post('products/:productId/barcodes') createBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string, @Body() body: unknown) { return this.catalog.createBarcode(this.principal(req), id, this.parse(schemas.barcode, body)); }
  @Get('barcodes/:barcode') lookupBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('barcode') barcode: string) { return this.catalog.lookupBarcode(this.principal(req), barcode); }
  @Post('price-lists') createPriceList(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createPriceList(this.principal(req), this.parse(schemas.priceList, body)); }
  @Post('price-lists/:priceListId/prices') setPrice(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string, @Body() body: unknown) { return this.catalog.setPrice(this.principal(req), id, this.parse(schemas.price, body)); }
  @Post('price-lists/:priceListId/outlets/:outletId') assignPriceList(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') priceListId: string, @Param('outletId') outletId: string, @Body() body: unknown) { return this.catalog.assignPriceList(this.principal(req), priceListId, outletId, this.parse(schemas.outletPriceList, body)); }
  @Post('price-lists/:priceListId/discounts') createDiscount(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string, @Body() body: unknown) { return this.catalog.createDiscount(this.principal(req), id, this.parse(schemas.discount, body)); }
}