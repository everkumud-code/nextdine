export type TaxProfileInput = {
  taxType: 'gst' | 'exempt' | 'non_gst';
  gstRate: number;
  cessRate?: number;
  taxInclusive: boolean;
};

export type GstCalculationInput = {
  unitPrice: number;
  quantity: number;
  profile: TaxProfileInput;
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
};

export type GstCalculation = {
  supplyType: 'intra_state' | 'inter_state' | 'not_applicable';
  currency: 'INR';
  quantity: number;
  unitPricePaise: number;
  grossBeforeTaxPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalTaxPaise: number;
  totalPaise: number;
  roundingAdjustmentPaise: number;
  rates: { gst: number; cess: number };
};

const toPaise = (amount: number): number => Math.round((amount + Number.EPSILON) * 100);
const round = (amount: number): number => Math.round(amount + Number.EPSILON);

function assertStateCode(value: string, field: string): void {
  if (!/^[0-9]{2}$/.test(value)) {
    throw new Error(`${field} must be a two-digit GST state code`);
  }
}

function assertRate(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`${field} must be between 0 and 100`);
  }
}

/**
 * Calculates an Indian GST estimate in integer paise.
 * The caller must supply the legally determined place of supply; this function
 * deliberately does not infer it from a customer's address or delivery mode.
 */
export function calculateGst(input: GstCalculationInput): GstCalculation {
  const { unitPrice, quantity, profile } = input;
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('unitPrice must be a non-negative number');
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('quantity must be greater than zero');
  assertStateCode(input.supplierStateCode, 'supplierStateCode');
  assertStateCode(input.placeOfSupplyStateCode, 'placeOfSupplyStateCode');

  const gstRate = profile.taxType === 'gst' ? profile.gstRate : 0;
  const cessRate = profile.taxType === 'gst' ? (profile.cessRate ?? 0) : 0;
  assertRate(gstRate, 'gstRate');
  assertRate(cessRate, 'cessRate');

  const unitPricePaise = toPaise(unitPrice);
  const grossBeforeTaxPaise = round(unitPricePaise * quantity);
  const totalRate = (gstRate + cessRate) / 100;
  const taxableValuePaise = profile.taxInclusive && totalRate > 0
    ? round(grossBeforeTaxPaise / (1 + totalRate))
    : grossBeforeTaxPaise;

  const totalGstPaise = round(taxableValuePaise * gstRate / 100);
  const cessPaise = round(taxableValuePaise * cessRate / 100);
  const intraState = input.supplierStateCode === input.placeOfSupplyStateCode;
  const cgstPaise = intraState ? Math.floor(totalGstPaise / 2) : 0;
  const sgstPaise = intraState ? totalGstPaise - cgstPaise : 0;
  const igstPaise = intraState ? 0 : totalGstPaise;
  const totalTaxPaise = totalGstPaise + cessPaise;
  const calculatedTotal = taxableValuePaise + totalTaxPaise;
  const totalPaise = profile.taxInclusive ? grossBeforeTaxPaise : calculatedTotal;

  return {
    supplyType: profile.taxType === 'gst' ? (intraState ? 'intra_state' : 'inter_state') : 'not_applicable',
    currency: 'INR',
    quantity,
    unitPricePaise,
    grossBeforeTaxPaise,
    taxableValuePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    cessPaise,
    totalTaxPaise,
    totalPaise,
    roundingAdjustmentPaise: totalPaise - calculatedTotal,
    rates: { gst: gstRate, cess: cessRate },
  };
}
