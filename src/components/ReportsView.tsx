import Decimal from 'decimal.js';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, toDecimal } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import type {
  Branch,
  Expense,
  InventoryBalance,
  Product,
  PurchaseOrder,
  RegisterSession,
  Sale,
  Tenant,
  TenantMember,
} from '../types/pos.ts';

interface ReportsViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  products: Product[];
  balances: InventoryBalance[];
  sales: Sale[];
  purchases: PurchaseOrder[];
  expenses: Expense[];
  registerSessions: RegisterSession[];
}

export function ReportsView({
  t,
  tenant,
  member,
  branches,
  products,
  balances,
  sales,
  purchases,
  expenses,
  registerSessions,
}: ReportsViewProps) {
  const [reportType, setReportType] = useState<
    'sales_branch' | 'sales_employee' | 'sales_product' | 'payments' | 'tax' | 'registers' | 'purchasing_expenses'
  >('sales_branch');
  const [branchFilter, setBranchFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const canSeeFinancial = hasPermission(member, 'reports.financial');
  const canExport = hasPermission(member, 'reports.export');

  const moneyFmt = (val: string | number) =>
    formatMoney(val, tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const completedSales = useMemo(() => {
    return sales.filter((s) => {
      if (s.status !== 'completed' && s.status !== 'partial_refund') return false;
      if (branchFilter !== 'all' && s.branchId !== branchFilter) return false;
      const ts = s.createdAt as { toDate?: () => Date } | undefined;
      if (ts?.toDate && (dateFrom || dateTo)) {
        const iso = ts.toDate().toISOString().slice(0, 10);
        if (dateFrom && iso < dateFrom) return false;
        if (dateTo && iso > dateTo) return false;
      }
      return true;
    });
  }, [sales, branchFilter, dateFrom, dateTo]);

  const reportRows = useMemo(() => {
    if (reportType === 'sales_branch') {
      const map = new Map<string, { label: string; count: number; revenue: Decimal; tax: Decimal; profit: Decimal }>();
      for (const s of completedSales) {
        const key = s.branchId;
        const cur = map.get(key) ?? {
          label: branchMap.get(key) ?? key,
          count: 0,
          revenue: new Decimal(0),
          tax: new Decimal(0),
          profit: new Decimal(0),
        };
        cur.count += 1;
        cur.revenue = cur.revenue.plus(toDecimal(s.grandTotal));
        cur.tax = cur.tax.plus(toDecimal(s.taxTotal ?? '0'));
        cur.profit = cur.profit.plus(toDecimal(s.grandTotal).minus(toDecimal(s.costTotal ?? '0')));
        map.set(key, cur);
      }
      return Array.from(map.values());
    }

    if (reportType === 'sales_employee') {
      const map = new Map<string, { label: string; count: number; revenue: Decimal; tax: Decimal; profit: Decimal }>();
      for (const s of completedSales) {
        const key = s.cashierUid;
        const cur = map.get(key) ?? {
          label: s.cashierName ?? key,
          count: 0,
          revenue: new Decimal(0),
          tax: new Decimal(0),
          profit: new Decimal(0),
        };
        cur.count += 1;
        cur.revenue = cur.revenue.plus(toDecimal(s.grandTotal));
        cur.tax = cur.tax.plus(toDecimal(s.taxTotal ?? '0'));
        cur.profit = cur.profit.plus(toDecimal(s.grandTotal).minus(toDecimal(s.costTotal ?? '0')));
        map.set(key, cur);
      }
      return Array.from(map.values());
    }

    if (reportType === 'sales_product') {
      const map = new Map<string, { label: string; count: number; revenue: Decimal; tax: Decimal; profit: Decimal }>();
      for (const s of completedSales) {
        for (const item of s.items) {
          const cur = map.get(item.productId) ?? {
            label: `${item.name} (${item.sku})`,
            count: 0,
            revenue: new Decimal(0),
            tax: new Decimal(0),
            profit: new Decimal(0),
          };
          const qty = toDecimal(item.quantity);
          cur.count += qty.toNumber();
          cur.revenue = cur.revenue.plus(toDecimal(item.lineTotal));
          cur.tax = cur.tax.plus(toDecimal(item.lineTax));
          cur.profit = cur.profit.plus(
            toDecimal(item.lineTotal).minus(qty.times(toDecimal(item.purchasePrice)))
          );
          map.set(item.productId, cur);
        }
      }
      return Array.from(map.values());
    }

    if (reportType === 'payments') {
      const map = new Map<string, { label: string; count: number; revenue: Decimal; tax: Decimal; profit: Decimal }>();
      for (const s of completedSales) {
        for (const p of s.payments) {
          const cur = map.get(p.method) ?? {
            label: p.method.toUpperCase(),
            count: 0,
            revenue: new Decimal(0),
            tax: new Decimal(0),
            profit: new Decimal(0),
          };
          cur.count += 1;
          cur.revenue = cur.revenue.plus(toDecimal(p.amount));
          map.set(p.method, cur);
        }
      }
      return Array.from(map.values());
    }

    if (reportType === 'tax') {
      let taxable = new Decimal(0);
      let tax = new Decimal(0);
      let gross = new Decimal(0);
      for (const s of completedSales) {
        gross = gross.plus(toDecimal(s.grandTotal));
        tax = tax.plus(toDecimal(s.taxTotal ?? '0'));
        taxable = taxable.plus(toDecimal(s.subtotal ?? '0').minus(toDecimal(s.discountTotal ?? '0')));
      }
      return [
        {
          label: 'Net Taxable Sales',
          count: completedSales.length,
          revenue: taxable,
          tax,
          profit: gross,
        },
      ];
    }

    if (reportType === 'registers') {
      return registerSessions.map((rs) => ({
        label: `${rs.openedByName ?? 'Cashier'} · ${rs.status.toUpperCase()}`,
        count: 1,
        revenue: toDecimal(rs.cashSales ?? '0').plus(toDecimal(rs.cardSales ?? '0')),
        tax: toDecimal(rs.expectedCash ?? rs.openingCash),
        profit: toDecimal(rs.cashDifference ?? '0'),
      }));
    }

    // purchasing_expenses
    const totalPo = purchases.reduce((acc, po) => acc.plus(toDecimal(po.grandTotal)), new Decimal(0));
    const totalExp = expenses
      .filter((e) => e.status === 'approved')
      .reduce((acc, e) => acc.plus(toDecimal(e.amount)), new Decimal(0));
    const invVal = balances.reduce((acc, b) => {
      const p = productMap.get(b.productId);
      return acc.plus(toDecimal(b.quantity).times(toDecimal(p?.purchasePrice ?? '0')));
    }, new Decimal(0));
    return [
      { label: 'Purchase Orders Total', count: purchases.length, revenue: totalPo, tax: new Decimal(0), profit: new Decimal(0) },
      { label: 'Approved Operating Expenses', count: expenses.filter((e) => e.status === 'approved').length, revenue: totalExp, tax: new Decimal(0), profit: new Decimal(0) },
      { label: 'Current Inventory Valuation', count: balances.length, revenue: invVal, tax: new Decimal(0), profit: new Decimal(0) },
    ];
  }, [reportType, completedSales, branchMap, registerSessions, purchases, expenses, balances, productMap]);

  const handleExport = () => {
    const data = reportRows.map((r) => ({
      Dimension: r.label,
      Count: r.count,
      Amount: r.revenue.toFixed(2),
      TaxOrExpected: r.tax.toFixed(2),
      ProfitOrVariance: canSeeFinancial ? r.profit.toFixed(2) : 'Restricted',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Report');
    XLSX.writeFile(wb, `roguebyte-report-${reportType}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navReports')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Branch, employee, product, payment method, tax, register, and margin analytics.
          </p>
        </div>

        {canExport && (
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportExcel')}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value as typeof reportType)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-medium"
        >
          <option value="sales_branch">Sales by Branch</option>
          <option value="sales_employee">Sales by Employee</option>
          <option value="sales_product">Sales by Product</option>
          <option value="payments">Payment Method Breakdown</option>
          <option value="tax">Tax Summary Report</option>
          <option value="registers">Cash Register Shifts</option>
          <option value="purchasing_expenses">Purchasing, Expenses & Inventory Valuation</option>
        </select>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">{t('allBranches')}</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
        />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
              <th className="py-3 px-4 text-left font-medium">Dimension</th>
              <th className="py-3 px-4 text-right font-medium">Count / Qty</th>
              <th className="py-3 px-4 text-right font-medium">
                {reportType === 'registers' ? 'Total Shift Sales' : 'Revenue / Amount'}
              </th>
              <th className="py-3 px-4 text-right font-medium">
                {reportType === 'registers' ? 'Expected Cash' : 'Tax'}
              </th>
              <th className="py-3 px-4 text-right font-medium">
                {reportType === 'registers' ? 'Variance' : 'Gross Profit / Total'}
              </th>
            </tr>
          </thead>
          <tbody>
            {reportRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-500">
                  {t('noDataFound')}
                </td>
              </tr>
            ) : (
              reportRows.map((row) => (
                <tr key={row.label} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-3 px-4 font-semibold">{row.label}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{row.count}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                    {moneyFmt(row.revenue.toString())}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {moneyFmt(row.tax.toString())}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {canSeeFinancial ? moneyFmt(row.profit.toString()) : t('restricted')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
