import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AccessTokenGuard } from '../auth/access-token.guard';
import type { AccessClaims } from '../auth/auth.types';
import { CatalogService } from './catalog.service';

const uuid = z.string().uuid();
const schemas = {
  category: z.object({ name: z.string().trim().min(2).max(120), parentId: uuid.nullable().optional() }),
  unit: z.object({ code: z.string().trim().min(1).max(16).transform(v => v.toUpperCase()), name: z.string().trim().min(1).max(64), precisionScale: z.number().int().min(0).max(6).default(3) }),
  product: z.object({ name: z.string().trim().min(2).max(180), categoryId: uuid.nullable().optional(), baseUnitId: uuid.nullable().optional(), sku: z.string().trim().max(64).nullable().optional(), description: z.string().trim().max(2000).nullable().optional(), foodType: z.enum(['veg','non_veg','egg','other']).default('other'), hsnCode: z.string().trim().max(16).nullable().optional(), taxProfileId: uuid.nullable().optional(), isInventoryTracked: z.boolean().default(false) }),
  productPatch: z.object({ name: z.string().trim().min(2).max(180).optional(), categoryId: uuid.nullable().optional(), baseUnitId: uuid.nullable().optional(), sku: z.string().trim().max(64).nullable().optional(), description: z.string().trim().max(2000).nullable().optional(), foodType: z.enum(['veg','non_veg','egg','other']).optional(), hsnCode: z.string().trim().max(16).nullable().optional(), taxProfileId: uuid.nullable().optional(), isInventoryTracked: z.boolean().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  variant: z.object({ name: z.string().trim().min(1).max(120), sku: z.string().trim().max(64).nullable().optional(), portionQuantity: z.number().positive().optional(), packQuantity: z.number().positive().optional(), packUnitId: uuid.nullable().optional() }),
  variantPatch: z.object({ name: z.string().trim().min(1).max(120).optional(), sku: z.string().trim().max(64).nullable().optional(), portionQuantity: z.number().positive().optional(), packQuantity: z.number().positive().optional(), packUnitId: uuid.nullable().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  barcode: z.object({ barcode: z.string().trim().min(1).max(128), variantId: uuid.nullable().optional(), symbology: z.enum(['code128','ean13','ean8','upca','qr']).default('code128'), isPrimary: z.boolean().default(false) }),
  barcodePatch: z.object({ barcode:z.string().trim().min(1).max(128).optional(), variantId:uuid.nullable().optional(), symbology:z.enum(['code128','ean13','ean8','upca','qr']).optional(), isPrimary:z.boolean().optional() }).strict().refine(v=>Object.keys(v).length>0,'At least one field is required'),
  priceList: z.object({ name: z.string().trim().min(2).max(120), channel: z.enum(['pos','online','delivery','takeaway']).default('pos'), currency: z.string().trim().length(3).default('INR').transform(v => v.toUpperCase()) }),
  price: z.object({ productId: uuid, variantId: uuid.nullable().optional(), amount: z.number().finite().min(0), validFrom: z.string().datetime().optional(), validTo: z.string().datetime().nullable().optional() }),
  pricePatch: z.object({ amount: z.number().finite().min(0).optional(), validFrom: z.string().datetime().optional(), validTo: z.string().datetime().nullable().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  outletPriceList: z.object({ isDefault: z.boolean().default(false) }),
  taxProfile: z.object({ name:z.string().trim().min(2).max(120), taxType:z.enum(['gst','exempt','non_gst']).default('gst'), gstRate:z.number().min(0).max(100).default(0), cessRate:z.number().min(0).max(100).default(0), hsnSacCode:z.string().trim().max(16).nullable().optional(), isTaxInclusive:z.boolean().default(false) }).refine(v => v.taxType === 'gst' || (v.gstRate === 0 && v.cessRate === 0), 'Exempt/non-GST profiles must have zero GST and cess'),
  taxProfilePatch: z.object({ name:z.string().trim().min(2).max(120).optional(), taxType:z.enum(['gst','exempt','non_gst']).optional(), gstRate:z.number().min(0).max(100).optional(), cessRate:z.number().min(0).max(100).optional(), hsnSacCode:z.string().trim().max(16).nullable().optional(), isTaxInclusive:z.boolean().optional() }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  discount: z.object({ productId: uuid, variantId: uuid.nullable().optional(), discountType: z.enum(['percentage','fixed']), discountValue: z.number().positive(), validFrom: z.string().datetime().optional(), validTo: z.string().datetime().nullable().optional() }),
  discountPatch: z.object({ discountType:z.enum(['percentage','fixed']).optional(), discountValue:z.number().positive().optional(), validFrom:z.string().datetime().optional(), validTo:z.string().datetime().nullable().optional() }).strict().refine(v=>Object.keys(v).length>0,'At least one field is required'),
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
  private id(value: string, field: string): string {
    const result = uuid.safeParse(value);
    if (!result.success) throw new BadRequestException({ code: 'INVALID_ID', field });
    return result.data;
  }
  @Get('categories') categories(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listCategories(this.principal(req)); }
  @Post('categories') createCategory(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createCategory(this.principal(req), this.parse(schemas.category, body)); }
  @Get('units') units(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listUnits(this.principal(req)); }
  @Post('units') createUnit(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createUnit(this.principal(req), this.parse(schemas.unit, body)); }
  @Get('products') products(@Req() req: Request & { user?: AccessClaims }, @Query('search') search?: string) { return this.catalog.listProducts(this.principal(req), search?.trim().slice(0,100) || null); }
  @Post('products') createProduct(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createProduct(this.principal(req), this.parse(schemas.product, body)); }
  @Get('products/:productId') product(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string) { return this.catalog.getProduct(this.principal(req), this.id(id,'productId')); }
  @Patch('products/:productId') updateProduct(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string, @Body() body: unknown) { return this.catalog.updateProduct(this.principal(req), this.id(id,'productId'), this.parse(schemas.productPatch, body)); }
  @Post('products/:productId/archive') archiveProduct(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string) { return this.catalog.archiveProduct(this.principal(req), this.id(id,'productId')); }
  @Get('products/:productId/variants') variants(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string) { return this.catalog.listVariants(this.principal(req), this.id(id,'productId')); }
  @Post('products/:productId/variants') createVariant(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string, @Body() body: unknown) { return this.catalog.createVariant(this.principal(req), this.id(id,'productId'), this.parse(schemas.variant, body)); }
  @Patch('products/:productId/variants/:variantId') updateVariant(@Req() req: Request & { user?: AccessClaims }, @Param('productId') productId: string, @Param('variantId') variantId: string, @Body() body: unknown) { return this.catalog.updateVariant(this.principal(req), this.id(productId,'productId'), this.id(variantId,'variantId'), this.parse(schemas.variantPatch, body)); }
  @Post('products/:productId/variants/:variantId/deactivate') deactivateVariant(@Req() req: Request & { user?: AccessClaims }, @Param('productId') productId: string, @Param('variantId') variantId: string) { return this.catalog.deactivateVariant(this.principal(req), this.id(productId,'productId'), this.id(variantId,'variantId')); }
  @Get('products/:productId/barcodes') barcodes(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string) { return this.catalog.listBarcodes(this.principal(req), this.id(id,'productId')); }
  @Post('products/:productId/barcodes') createBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('productId') id: string, @Body() body: unknown) { return this.catalog.createBarcode(this.principal(req), this.id(id,'productId'), this.parse(schemas.barcode, body)); }
  @Patch('products/:productId/barcodes/:barcodeId') updateBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('productId') productId: string, @Param('barcodeId') barcodeId: string, @Body() body: unknown) { return this.catalog.updateBarcode(this.principal(req), this.id(productId,'productId'), this.id(barcodeId,'barcodeId'), this.parse(schemas.barcodePatch, body)); }
  @Post('products/:productId/barcodes/:barcodeId/deactivate') deactivateBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('productId') productId: string, @Param('barcodeId') barcodeId: string) { return this.catalog.deactivateBarcode(this.principal(req), this.id(productId,'productId'), this.id(barcodeId,'barcodeId')); }
  @Get('barcodes/:barcode') lookupBarcode(@Req() req: Request & { user?: AccessClaims }, @Param('barcode') barcode: string) { return this.catalog.lookupBarcode(this.principal(req), barcode); }
  @Get('tax-profiles') taxProfiles(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listTaxProfiles(this.principal(req)); }
  @Post('tax-profiles') createTaxProfile(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createTaxProfile(this.principal(req), this.parse(schemas.taxProfile, body)); }
  @Patch('tax-profiles/:taxProfileId') updateTaxProfile(@Req() req: Request & { user?: AccessClaims }, @Param('taxProfileId') id: string, @Body() body: unknown) { return this.catalog.updateTaxProfile(this.principal(req), this.id(id,'taxProfileId'), this.parse(schemas.taxProfilePatch, body)); }
  @Post('tax-profiles/:taxProfileId/deactivate') deactivateTaxProfile(@Req() req: Request & { user?: AccessClaims }, @Param('taxProfileId') id: string) { return this.catalog.deactivateTaxProfile(this.principal(req), this.id(id,'taxProfileId')); }
  @Get('outlets/:outletId/price-lists') outletPriceLists(@Req() req: Request & { user?: AccessClaims }, @Param('outletId') id: string) { return this.catalog.listOutletPriceLists(this.principal(req), this.id(id,'outletId')); }
  @Get('price-lists') priceLists(@Req() req: Request & { user?: AccessClaims }) { return this.catalog.listPriceLists(this.principal(req)); }
  @Post('price-lists') createPriceList(@Req() req: Request & { user?: AccessClaims }, @Body() body: unknown) { return this.catalog.createPriceList(this.principal(req), this.parse(schemas.priceList, body)); }
  @Get('price-lists/:priceListId/prices') prices(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string, @Query('productId') productId?: string) { return this.catalog.listPrices(this.principal(req), this.id(id,'priceListId'), productId ? this.id(productId,'productId') : null); }
  @Post('price-lists/:priceListId/prices') setPrice(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string, @Body() body: unknown) { return this.catalog.setPrice(this.principal(req), this.id(id,'priceListId'), this.parse(schemas.price, body)); }
  @Patch('price-lists/:priceListId/prices/:priceId') updatePrice(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') listId: string, @Param('priceId') priceId: string, @Body() body: unknown) { return this.catalog.updatePrice(this.principal(req), this.id(listId,'priceListId'), this.id(priceId,'priceId'), this.parse(schemas.pricePatch, body)); }
  @Get('price-lists/:priceListId/discounts') discounts(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string) { return this.catalog.listDiscounts(this.principal(req), this.id(id,'priceListId')); }
  @Post('price-lists/:priceListId/outlets/:outletId') assignPriceList(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') priceListId: string, @Param('outletId') outletId: string, @Body() body: unknown) { return this.catalog.assignPriceList(this.principal(req), this.id(priceListId,'priceListId'), this.id(outletId,'outletId'), this.parse(schemas.outletPriceList, body)); }
  @Patch('price-lists/:priceListId/discounts/:discountId') updateDiscount(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') listId: string, @Param('discountId') discountId: string, @Body() body: unknown) { return this.catalog.updateDiscount(this.principal(req), this.id(listId,'priceListId'), this.id(discountId,'discountId'), this.parse(schemas.discountPatch, body)); }
  @Post('price-lists/:priceListId/discounts/:discountId/deactivate') deactivateDiscount(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') listId: string, @Param('discountId') discountId: string) { return this.catalog.deactivateDiscount(this.principal(req), this.id(listId,'priceListId'), this.id(discountId,'discountId')); }
  @Post('price-lists/:priceListId/discounts') createDiscount(@Req() req: Request & { user?: AccessClaims }, @Param('priceListId') id: string, @Body() body: unknown) { return this.catalog.createDiscount(this.principal(req), this.id(id,'priceListId'), this.parse(schemas.discount, body)); }
}
