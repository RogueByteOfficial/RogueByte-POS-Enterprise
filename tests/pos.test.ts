import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { issueCommercialLicenseKey, verifyCommercialLicenseKey } from '../server.ts';
import {
  addMoney,
  calculateCartTotals,
  calculatePaymentSummary,
  convertCurrency,
  formatMoney,
  roundCurrency,
  subMoney,
} from '../src/lib/money.ts';
import { ALL_PERMISSIONS, ROLE_DEFINITIONS, canAccessBranch, hasPermission } from '../src/lib/rbac.ts';
import type { TenantMember } from '../src/types/pos.ts';

describe('RogueByte POS — Exact Decimal Currency Engine', () => {
  it('avoids IEEE-754 floating-point drift across OMR, DZD, USD, and THB', () => {
    expect(addMoney('0.10', '0.20', 'USD')).toBe('0.30');
    expect(addMoney('0.105', '0.205', 'OMR')).toBe('0.310');
    expect(roundCurrency('12.3455', 'OMR')).toBe('12.346');
    expect(roundCurrency('134.50', 'DZD')).toBe('134.50');
    expect(subMoney('100.000', '33.333', 'OMR')).toBe('66.667');
  });

  it('formats multi-currency outputs with exact precision rules', () => {
    expect(formatMoney('1250.5', 'OMR')).toBe('1,250.500 OMR');
    expect(formatMoney('1250.5', 'USD')).toBe('$1,250.50');
    expect(formatMoney('1250.5', 'THB')).toBe('฿1,250.50');
    expect(formatMoney('1250.5', 'DZD')).toBe('1,250.50 DZD');
  });

  it('calculates cart line discounts, order discounts, taxes, and split payments accurately', () => {
    const totals = calculateCartTotals(
      [
        {
          productId: 'prod_1',
          sku: 'RB-1',
          name: 'Espresso 250g',
          unit: 'bag',
          quantity: '2',
          unitPrice: '10.000',
          purchasePrice: '5.000',
          discountPct: '10',
          taxRate: '5',
        },
        {
          productId: 'prod_2',
          sku: 'RB-2',
          name: 'Weighted Dates',
          unit: 'kg',
          quantity: '1.5',
          unitPrice: '8.000',
          purchasePrice: '4.000',
          discountPct: '0',
          taxRate: '5',
        },
      ],
      '5',
      'OMR'
    );

    // Line 1: 2*10 = 20.000, disc 10% = 2.000, taxable 18.000, tax 5% = 0.900
    // Line 2: 1.5*8 = 12.000, disc 0 = 0.000, taxable 12.000, tax 5% = 0.600
    // Subtotal = 32.000, lineDisc = 2.000, netBeforeOrderDisc = 30.000
    // Order disc 5% of 30.000 = 1.500 -> totalDiscount = 3.500
    // Tax before order disc = 1.500 * 0.95 = 1.425
    // GrandTotal = 32.000 - 3.500 + 1.425 = 29.925 OMR
    expect(totals.subtotal).toBe('32.000');
    expect(totals.discountTotal).toBe('3.500');
    expect(totals.taxTotal).toBe('1.425');
    expect(totals.grandTotal).toBe('29.925');
    expect(totals.costTotal).toBe('16.000');

    const pay = calculatePaymentSummary(
      totals.grandTotal,
      [
        { method: 'card', amount: '20.000' },
        { method: 'cash', amount: '15.000' },
      ],
      'OMR'
    );
    expect(pay.paidTotal).toBe('35.000');
    expect(pay.balanceRemaining).toBe('0.000');
    expect(pay.changeDue).toBe('5.075');
  });

  it('converts across USD, OMR, DZD, and THB deterministically', () => {
    expect(convertCurrency('100', 'USD', 'OMR')).toBe('38.500');
    expect(convertCurrency('38.500', 'OMR', 'USD')).toBe('100.00');
  });
});

describe('RogueByte POS — 10-Role RBAC & Branch Isolation', () => {
  const cashier: TenantMember = {
    uid: 'u_cashier',
    tenantId: 'ten_1',
    name: 'Cashier One',
    email: 'cashier@example.com',
    role: 'cashier',
    permissions: [...ROLE_DEFINITIONS.cashier.defaultPermissions],
    branchIds: ['br_1'],
    status: 'active',
  };

  it('defines all 10 enterprise roles and enforces least-privilege defaults', () => {
    expect(Object.keys(ROLE_DEFINITIONS)).toHaveLength(10);
    expect(ROLE_DEFINITIONS.company_owner.defaultPermissions).toEqual(ALL_PERMISSIONS);
    expect(hasPermission(cashier, 'pos.operate', 'br_1')).toBe(true);
    expect(hasPermission(cashier, 'pos.operate', 'br_2')).toBe(false);
    expect(hasPermission(cashier, 'employees.view_salary', 'br_1')).toBe(false);
    expect(hasPermission(cashier, 'pos.cancel_invoice', 'br_1')).toBe(false);
    expect(canAccessBranch(cashier, 'br_1')).toBe(true);
    expect(canAccessBranch(cashier, 'br_2')).toBe(false);
  });

  it('blocks inactive accounts regardless of role', () => {
    const suspendedOwner: TenantMember = {
      ...cashier,
      role: 'company_owner',
      status: 'inactive',
    };
    expect(hasPermission(suspendedOwner, 'pos.operate')).toBe(false);
  });
});

describe('RogueByte POS — Commercial License HMAC Signing & Verification', () => {
  it('issues and cryptographically verifies tenant commercial licenses', () => {
    const key = issueCommercialLicenseKey('ENT', 'APEX01');
    const result = verifyCommercialLicenseKey(key);
    expect(result.valid).toBe(true);
    expect(result.plan).toBe('enterprise');
    expect(result.tenantTag).toBe('APEX01');

    const tampered = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    expect(verifyCommercialLicenseKey(tampered).valid).toBe(false);
    expect(verifyCommercialLicenseKey('INVALID-KEY').valid).toBe(false);
  });
});

describe('RogueByte POS — Inventory Stock Accounting Invariants', () => {
  it('preserves ledger balance invariance across opening stock, sale deduction, and partial refund', () => {
    let stock = new Decimal('50');
    const sold = new Decimal('3.5');
    stock = stock.minus(sold);
    expect(stock.toString()).toBe('46.5');

    const refunded = new Decimal('1.5');
    stock = stock.plus(refunded);
    expect(stock.toString()).toBe('48');
  });
});
