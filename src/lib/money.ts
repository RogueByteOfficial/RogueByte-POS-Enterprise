import Decimal from 'decimal.js';
import type { CurrencyCode, SaleLineItem, SalePayment } from '../types/pos.ts';

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export interface CurrencyConfig {
  code: CurrencyCode;
  name: string;
  symbol: string;
  decimals: number;
  defaultPosition: 'before' | 'after';
  rateFromUSD: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  OMR: {
    code: 'OMR',
    name: 'Omani Rial',
    symbol: 'OMR',
    decimals: 3,
    defaultPosition: 'after',
    rateFromUSD: '0.385',
  },
  DZD: {
    code: 'DZD',
    name: 'Algerian Dinar',
    symbol: 'DZD',
    decimals: 2,
    defaultPosition: 'after',
    rateFromUSD: '134.50',
  },
  USD: {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    decimals: 2,
    defaultPosition: 'before',
    rateFromUSD: '1.00',
  },
  THB: {
    code: 'THB',
    name: 'Thai Baht',
    symbol: '฿',
    decimals: 2,
    defaultPosition: 'before',
    rateFromUSD: '34.80',
  },
};

export function toDecimal(value: string | number | Decimal | undefined | null): Decimal {
  if (value === undefined || value === null || value === '') {
    return new Decimal(0);
  }
  try {
    return new Decimal(value);
  } catch {
    return new Decimal(0);
  }
}

export function roundCurrency(value: string | number | Decimal, currency: CurrencyCode): string {
  const decimals = CURRENCIES[currency]?.decimals ?? 2;
  return toDecimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals);
}

export function addMoney(a: string | number, b: string | number, currency: CurrencyCode): string {
  return roundCurrency(toDecimal(a).plus(toDecimal(b)), currency);
}

export function subMoney(a: string | number, b: string | number, currency: CurrencyCode): string {
  return roundCurrency(toDecimal(a).minus(toDecimal(b)), currency);
}

export function mulMoney(a: string | number, b: string | number, currency: CurrencyCode): string {
  return roundCurrency(toDecimal(a).times(toDecimal(b)), currency);
}

export function convertCurrency(
  amount: string | number,
  from: CurrencyCode,
  to: CurrencyCode
): string {
  if (from === to) return roundCurrency(amount, to);
  const inUsd = toDecimal(amount).div(toDecimal(CURRENCIES[from].rateFromUSD));
  const converted = inUsd.times(toDecimal(CURRENCIES[to].rateFromUSD));
  return roundCurrency(converted, to);
}

export interface FormatMoneyOptions {
  position?: 'before' | 'after';
  thousandsSeparator?: string;
  decimalSeparator?: string;
  showCode?: boolean;
}

export function formatMoney(
  value: string | number | undefined | null,
  currency: CurrencyCode,
  options?: FormatMoneyOptions
): string {
  const cfg = CURRENCIES[currency] ?? CURRENCIES.USD;
  const fixed = roundCurrency(value ?? 0, currency);
  const isNeg = fixed.startsWith('-');
  const unsigned = isNeg ? fixed.slice(1) : fixed;
  const [intPart, fracPart] = unsigned.split('.');
  const thousandsSep = options?.thousandsSeparator ?? ',';
  const decimalSep = options?.decimalSeparator ?? '.';
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSep);
  const formattedNumber = fracPart !== undefined ? `${groupedInt}${decimalSep}${fracPart}` : groupedInt;
  const symbol = options?.showCode ? cfg.code : cfg.symbol;
  const pos = options?.position ?? cfg.defaultPosition;
  const sign = isNeg ? '-' : '';
  return pos === 'before' ? `${sign}${symbol}${formattedNumber}` : `${sign}${formattedNumber} ${symbol}`;
}

export interface CartItemInput {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: string | number;
  unitPrice: string;
  purchasePrice: string;
  discountPct: string | number;
  taxRate: string | number;
}

export function calculateLineItem(item: CartItemInput, currency: CurrencyCode): SaleLineItem {
  const decimals = CURRENCIES[currency]?.decimals ?? 2;
  const qty = toDecimal(item.quantity);
  const price = toDecimal(item.unitPrice);
  const discPct = Decimal.min(Decimal.max(toDecimal(item.discountPct), 0), 100);
  const taxPct = Decimal.max(toDecimal(item.taxRate), 0);

  const gross = qty.times(price);
  const lineDiscount = gross.times(discPct).div(100).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const taxable = gross.minus(lineDiscount);
  const lineTax = taxable.times(taxPct).div(100).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const lineTotal = taxable.plus(lineTax).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);

  return {
    productId: item.productId,
    sku: item.sku,
    name: item.name,
    unit: item.unit,
    quantity: qty.toString(),
    unitPrice: roundCurrency(price, currency),
    purchasePrice: roundCurrency(item.purchasePrice, currency),
    discountPct: discPct.toFixed(2),
    taxRate: taxPct.toFixed(2),
    lineSubtotal: gross.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals),
    lineDiscount: lineDiscount.toFixed(decimals),
    lineTax: lineTax.toFixed(decimals),
    lineTotal: lineTotal.toFixed(decimals),
  };
}

export interface CartTotals {
  items: SaleLineItem[];
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  costTotal: string;
}

export function calculateCartTotals(
  rawItems: CartItemInput[],
  orderDiscountPct: string | number,
  currency: CurrencyCode
): CartTotals {
  const decimals = CURRENCIES[currency]?.decimals ?? 2;
  const computedItems = rawItems.map((item) => calculateLineItem(item, currency));
  const extraDiscPct = Decimal.min(Decimal.max(toDecimal(orderDiscountPct), 0), 100);

  let subtotalAcc = new Decimal(0);
  let lineDiscountAcc = new Decimal(0);
  let taxAcc = new Decimal(0);
  let costAcc = new Decimal(0);

  for (const line of computedItems) {
    subtotalAcc = subtotalAcc.plus(toDecimal(line.lineSubtotal));
    lineDiscountAcc = lineDiscountAcc.plus(toDecimal(line.lineDiscount));
    taxAcc = taxAcc.plus(toDecimal(line.lineTax));
    costAcc = costAcc.plus(toDecimal(line.quantity).times(toDecimal(line.purchasePrice)));
  }

  const netBeforeOrderDisc = subtotalAcc.minus(lineDiscountAcc);
  const orderDiscAmt = netBeforeOrderDisc.times(extraDiscPct).div(100).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);

  // Proportionally reduce tax when an order-level discount applies
  const taxAfterOrderDisc = extraDiscPct.gt(0)
    ? taxAcc.times(new Decimal(1).minus(extraDiscPct.div(100))).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
    : taxAcc.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);

  const totalDiscount = lineDiscountAcc.plus(orderDiscAmt).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const grandTotal = subtotalAcc.minus(totalDiscount).plus(taxAfterOrderDisc).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);

  return {
    items: computedItems,
    subtotal: subtotalAcc.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals),
    discountTotal: totalDiscount.toFixed(decimals),
    taxTotal: taxAfterOrderDisc.toFixed(decimals),
    grandTotal: Decimal.max(grandTotal, 0).toFixed(decimals),
    costTotal: costAcc.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals),
  };
}

export function calculatePaymentSummary(
  grandTotal: string,
  payments: SalePayment[],
  currency: CurrencyCode
): { paidTotal: string; balanceRemaining: string; changeDue: string } {
  const decimals = CURRENCIES[currency]?.decimals ?? 2;
  const totalDue = toDecimal(grandTotal);
  const paid = payments.reduce((acc, p) => acc.plus(toDecimal(p.amount)), new Decimal(0));
  const diff = paid.minus(totalDue);

  return {
    paidTotal: paid.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals),
    balanceRemaining: diff.lt(0) ? diff.abs().toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals) : (0).toFixed(decimals),
    changeDue: diff.gt(0) ? diff.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals) : (0).toFixed(decimals),
  };
}
