import Decimal from 'decimal.js';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, toDecimal } from '../lib/money.ts';
import type {
  Branch,
  Expense,
  InventoryBalance,
  Product,
  Register,
  Sale,
  Tenant,
} from '../types/pos.ts';

interface DashboardViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  branches: Branch[];
  products: Product[];
  balances: InventoryBalance[];
  sales: Sale[];
  expenses: Expense[];
  registers: Register[];
  onNavigatePos: () => void;
}

export function DashboardView({
  t,
  tenant,
  branches,
  products,
  balances,
  sales,
  expenses,
  registers,
  onNavigatePos,
}: DashboardViewProps) {
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const moneyFmt = (val: string | number) =>
    formatMoney(val, tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const filteredSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          (s.status === 'completed' || s.status === 'partial_refund') &&
          (branchFilter === 'all' || s.branchId === branchFilter)
      ),
    [sales, branchFilter]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          e.status === 'approved' &&
          (branchFilter === 'all' || e.branchId === branchFilter)
      ),
    [expenses, branchFilter]
  );

  const metrics = useMemo(() => {
    let revenue = new Decimal(0);
    let cost = new Decimal(0);
    for (const s of filteredSales) {
      revenue = revenue.plus(toDecimal(s.grandTotal));
      cost = cost.plus(toDecimal(s.costTotal ?? '0'));
    }
    const grossProfit = revenue.minus(cost);
    const totalExpenses = filteredExpenses.reduce((acc, e) => acc.plus(toDecimal(e.amount)), new Decimal(0));
    const netProfit = grossProfit.minus(totalExpenses);

    const productMap = new Map(products.map((p) => [p.id, p]));
    let invValue = new Decimal(0);
    for (const b of balances) {
      if (branchFilter !== 'all' && b.branchId !== branchFilter) continue;
      const p = productMap.get(b.productId);
      if (!p) continue;
      invValue = invValue.plus(toDecimal(b.quantity).times(toDecimal(p.purchasePrice)));
    }

    return {
      revenue: revenue.toString(),
      salesCount: filteredSales.length,
      grossProfit: grossProfit.toString(),
      totalExpenses: totalExpenses.toString(),
      netProfit: netProfit.toString(),
      invValue: invValue.toString(),
    };
  }, [filteredSales, filteredExpenses, balances, products, branchFilter]);

  const lowStockRows = useMemo(() => {
    const stockByProd = new Map<string, Decimal>();
    for (const b of balances) {
      if (branchFilter !== 'all' && b.branchId !== branchFilter) continue;
      const prev = stockByProd.get(b.productId) ?? new Decimal(0);
      stockByProd.set(b.productId, prev.plus(toDecimal(b.quantity)));
    }
    return products
      .filter((p) => p.status === 'active' && p.productType !== 'service')
      .map((p) => {
        const qty = stockByProd.get(p.id) ?? new Decimal(0);
        const min = p.minStock ?? 5;
        return { product: p, qty: qty.toNumber(), min };
      })
      .filter((row) => row.qty <= row.min)
      .sort((a, b) => a.qty - b.qty)
      .slice(0, 8);
  }, [products, balances, branchFilter]);

  const bestSellers = useMemo(() => {
    const map = new Map<string, { name: string; sku: string; qty: Decimal; rev: Decimal }>();
    for (const s of filteredSales) {
      for (const item of s.items) {
        const cur = map.get(item.productId) ?? {
          name: item.name,
          sku: item.sku,
          qty: new Decimal(0),
          rev: new Decimal(0),
        };
        cur.qty = cur.qty.plus(toDecimal(item.quantity));
        cur.rev = cur.rev.plus(toDecimal(item.lineTotal));
        map.set(item.productId, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.rev.comparedTo(a.rev))
      .slice(0, 6);
  }, [filteredSales]);

  const chartData = useMemo(() => {
    const buckets = new Map<string, { label: string; revenue: number; profit: number }>();
    for (const s of [...filteredSales].reverse()) {
      const ts = s.createdAt as { toDate?: () => Date } | undefined;
      const dateStr = ts?.toDate ? ts.toDate().toISOString().slice(5, 10) : 'Today';
      const cur = buckets.get(dateStr) ?? { label: dateStr, revenue: 0, profit: 0 };
      const rev = toDecimal(s.grandTotal);
      const prof = rev.minus(toDecimal(s.costTotal ?? '0'));
      cur.revenue = Number(toDecimal(cur.revenue).plus(rev).toFixed(2));
      cur.profit = Number(toDecimal(cur.profit).plus(prof).toFixed(2));
      buckets.set(dateStr, cur);
    }
    return Array.from(buckets.values()).slice(-10);
  }, [filteredSales]);

  const openRegistersCount = registers.filter((r) => r.status === 'open').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t('navDashboard')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {tenant.companyName} · {tenant.primaryCurrency} · {openRegistersCount}/{registers.length} registers open
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-200"
          >
            <option value="all">{t('allBranches')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onNavigatePos}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('navPos')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('totalRevenue')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {moneyFmt(metrics.revenue)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('totalSalesCount')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.salesCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('grossProfit')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {moneyFmt(metrics.grossProfit)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('totalExpenses')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {moneyFmt(metrics.totalExpenses)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('netProfit')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
            {moneyFmt(metrics.netProfit)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('inventoryValue')}</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {moneyFmt(metrics.invValue)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('salesTrend')}</h2>
            <span className="text-xs font-mono text-slate-500">{tenant.primaryCurrency}</span>
          </div>
          {chartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              <p>Complete your first POS transaction to populate revenue trends.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="revenue" name={t('totalRevenue')} fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name={t('grossProfit')} fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('bestSellingProducts')}</h2>
            <span className="text-xs text-slate-500 font-mono">{bestSellers.length} items</span>
          </div>
          {bestSellers.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              {t('noDataFound')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 text-left font-medium">{t('productName')}</th>
                    <th className="py-2 text-right font-medium">Qty</th>
                    <th className="py-2 text-right font-medium">{t('totalRevenue')}</th>
                  </tr>
                </thead>
                <tbody>
                  {bestSellers.map((row) => (
                    <tr key={row.sku} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                      <td className="py-2.5 pr-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">{row.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{row.sku}</div>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{row.qty.toString()}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                        {moneyFmt(row.rev.toString())}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('lowStockAlerts')}</h2>
          <span className="text-xs font-mono text-slate-500">{lowStockRows.length} alerts</span>
        </div>
        {lowStockRows.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
            All stocked items are above their minimum reorder thresholds.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-left font-medium">{t('sku')}</th>
                  <th className="py-2 text-left font-medium">{t('productName')}</th>
                  <th className="py-2 text-right font-medium">Available</th>
                  <th className="py-2 text-right font-medium">Min Threshold</th>
                  <th className="py-2 text-right font-medium">{t('status')}</th>
                </tr>
              </thead>
              <tbody>
                {lowStockRows.map(({ product, qty, min }) => (
                  <tr key={product.id} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">{product.sku}</td>
                    <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{product.name}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold">{qty} {product.unit}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-500">{min} {product.unit}</td>
                    <td className="py-2.5 text-right font-medium">
                      <span className={qty <= 0 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}>
                        {qty <= 0 ? t('outOfStock') : 'Low Stock'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
