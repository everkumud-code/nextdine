/**
 * Cash drawer arithmetic is performed in integer paise to avoid floating-point
 * drift during repeated cash-in/cash-out movements.
 */
export type DrawerAmounts = {
  openingFloat: number | string;
  cashSales: number | string;
  cashIn: number | string;
  cashOut: number | string;
};

function toPaise(value: number | string): bigint {
  let raw: string;
  if (typeof value === 'number') {
    const scaled = value * 100;
    if (!Number.isFinite(value) || Math.abs(scaled - Math.round(scaled)) >= 1e-7) {
      throw new RangeError('Cash amounts must be non-negative values with at most two decimal places');
    }
    raw = value.toFixed(2);
  } else {
    raw = value.trim();
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new RangeError('Cash amounts must be non-negative values with at most two decimal places');
  return BigInt(match[1] ?? '0') * 100n + BigInt((match[2] ?? '').padEnd(2, '0') || '0');
}

function fromPaise(value: bigint): string {
  const whole = value / 100n;
  const fraction = (value % 100n).toString().padStart(2, '0');
  return whole.toString() + '.' + fraction;
}

export function calculateExpectedCash(amounts: DrawerAmounts): string {
  const expected = toPaise(amounts.openingFloat) + toPaise(amounts.cashSales)
    + toPaise(amounts.cashIn) - toPaise(amounts.cashOut);
  return fromPaise(expected);
}

export function assertCashAvailable(expectedCash: number | string, requestedCashOut: number | string): void {
  if (toPaise(requestedCashOut) > toPaise(expectedCash)) {
    throw new RangeError('Cash-out amount exceeds the expected cash available in the drawer');
  }
}

/** Signed drawer variance in paise: counted cash minus expected cash. */
export function calculateCashVariance(expectedCash: number | string, countedCash: number | string): string {
  const variance = toPaise(countedCash) - toPaise(expectedCash);
  const sign = variance < 0n ? '-' : '';
  const absolute = variance < 0n ? -variance : variance;
  return sign + fromPaise(absolute);
}
