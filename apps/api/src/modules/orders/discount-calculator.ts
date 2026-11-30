export type DiscountInput = {
  unitPrice: number;
  quantity: number;
  discountType?: 'percentage' | 'fixed' | null;
  discountValue?: number | null;
};

export type DiscountCalculation = {
  listUnitPricePaise: number;
  unitPricePaise: number;
  discountAmountPaise: number;
};

/** Applies one server-selected catalogue discount before GST, using integer paise. */
export function calculateDiscount(input: DiscountInput): DiscountCalculation {
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) throw new Error('unitPrice must be non-negative');
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('quantity must be positive');
  const listUnitPricePaise = Math.round((input.unitPrice + Number.EPSILON) * 100);
  const value = input.discountValue ?? 0;
  if (!Number.isFinite(value) || value < 0) throw new Error('discountValue must be non-negative');
  if (input.discountType === 'percentage' && value > 100) throw new Error('percentage discount cannot exceed 100');
  const rawDiscountPaise = input.discountType === 'percentage'
    ? Math.round(listUnitPricePaise * value / 100)
    : input.discountType === 'fixed' ? Math.round(value * 100) : 0;
  const unitDiscountPaise = Math.min(listUnitPricePaise, rawDiscountPaise);
  return {
    listUnitPricePaise,
    unitPricePaise: listUnitPricePaise - unitDiscountPaise,
    discountAmountPaise: Math.round(unitDiscountPaise * input.quantity),
  };
}