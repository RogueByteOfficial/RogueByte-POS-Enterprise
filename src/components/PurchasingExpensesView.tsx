import Decimal from 'decimal.js';
import { serverTimestamp } from 'firebase/firestore';
import { Check, PackageCheck, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, roundCurrency, toDecimal } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  createEntityDoc,
  makeId,
  receivePurchaseOrderTransaction,
  updateEntityDoc,
  writeAuditLog,
} from '../services/posDatabase.ts';
import type {
  Branch,
  Expense,
  Product,
  PurchaseLineItem,
  PurchaseOrder,
  Supplier,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';

interface PurchasingExpensesViewProps {
  t: (k: TranslationKey) => string;
  mode: 'purchasing' | 'expenses';
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  products: Product[];
  purchases: PurchaseOrder[];
  expenses: Expense[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PurchasingExpensesView({
  t,
  mode,
  tenant,
  member,
  branches,
  warehouses,
  suppliers,
  products,
  purchases,
  expenses,
  onNotify,
}: PurchasingExpensesViewProps) {
  const [showPoModal, setShowPoModal] = useState(false);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [poProductId, setPoProductId] = useState(products[0]?.id ?? '');
  const [poQty, setPoQty] = useState('10');
  const [poCost, setPoCost] = useState(products[0]?.purchasePrice ?? '10');
  const [poLines, setPoLines] = useState<PurchaseLineItem[]>([]);
  const [receivingPo, setReceivingPo] = useState<PurchaseOrder | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});

  // Expense form
  const [showExpModal, setShowExpModal] = useState(false);
  const [expBranchId, setExpBranchId] = useState(branches[0]?.id ?? '');
  const [expCategory, setExpCategory] = useState('Utilities & Operations');
  const [expAmount, setExpAmount] = useState('0');
  const [expMethod, setExpMethod] = useState<'cash' | 'card' | 'bank_transfer'>('bank_transfer');
  const [expDesc, setExpDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const moneyFmt = (val?: string) =>
    formatMoney(val ?? '0', tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const addPoLine = () => {
    const p = products.find((item) => item.id === poProductId);
    if (!p) return;
    const qty = toDecimal(poQty);
    const cost = toDecimal(poCost);
    const lineTotal = roundCurrency(qty.times(cost), tenant.primaryCurrency);
    setPoLines((prev) => [
      ...prev,
      {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        orderedQty: qty.toString(),
        receivedQty: '0',
        unitCost: roundCurrency(cost, tenant.primaryCurrency),
        taxRate: p.taxRate,
        lineTotal,
      },
    ]);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'purchasing.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    if (poLines.length === 0) {
      onNotify('error', 'Add at least one item to the purchase order.');
      return;
    }
    const sup = suppliers.find((s) => s.id === supplierId);
    const grandTotal = poLines.reduce((acc, l) => acc.plus(toDecimal(l.lineTotal)), new Decimal(0));
    const poId = makeId('po');
    const poNumber = `PO-${Date.now().toString(36).toUpperCase()}`;

    setSubmitting(true);
    try {
      await createEntityDoc(tenant.id, 'purchases', poId, {
        id: poId,
        tenantId: tenant.id,
        poNumber,
        supplierId: sup?.id ?? '',
        supplierName: sup?.name ?? 'Supplier',
        branchId,
        warehouseId,
        status: 'ordered',
        subtotal: roundCurrency(grandTotal, tenant.primaryCurrency),
        taxTotal: roundCurrency(0, tenant.primaryCurrency),
        grandTotal: roundCurrency(grandTotal, tenant.primaryCurrency),
        paidTotal: roundCurrency(0, tenant.primaryCurrency),
        items: poLines,
        createdByUid: member.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } satisfies PurchaseOrder);
      setShowPoModal(false);
      setPoLines([]);
      onNotify('success', `Purchase order ${poNumber} created.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create PO.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceiveGoods = async () => {
    if (!receivingPo) return;
    if (!hasPermission(member, 'inventory.receive')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setSubmitting(true);
    try {
      await receivePurchaseOrderTransaction({
        tenantId: tenant.id,
        po: receivingPo,
        receivedQuantities: receiveQtys,
        actorUid: member.uid,
        actorName: member.name,
      });
      setReceivingPo(null);
      onNotify('success', `Stock received into warehouse for ${receivingPo.poNumber}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to receive goods.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'expenses.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    const expId = makeId('exp');
    setSubmitting(true);
    try {
      await createEntityDoc(tenant.id, 'expenses', expId, {
        id: expId,
        tenantId: tenant.id,
        branchId: expBranchId,
        category: expCategory,
        amount: roundCurrency(expAmount, tenant.primaryCurrency),
        paymentMethod: expMethod,
        description: expDesc,
        status: 'pending',
        recordedByUid: member.uid,
        recordedByName: member.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } satisfies Expense);
      setShowExpModal(false);
      setExpAmount('0');
      setExpDesc('');
      onNotify('success', 'Expense recorded (pending approval).');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to record expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExpenseDecision = async (exp: Expense, status: 'approved' | 'rejected') => {
    if (!hasPermission(member, 'expenses.approve', exp.branchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    try {
      await updateEntityDoc(tenant.id, 'expenses', exp.id, {
        status,
        approvedByUid: member.uid,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        tenantId: tenant.id,
        actorUid: member.uid,
        actorEmail: member.email,
        action: `EXPENSE_${status.toUpperCase()}`,
        entityType: 'expense',
        entityId: exp.id,
        details: `${exp.category} · ${exp.amount} ${tenant.primaryCurrency}`,
      });
      onNotify('success', `Expense ${status}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update expense.');
    }
  };

  if (mode === 'expenses') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">{t('navExpenses')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Branch expense tracking with manager approval workflow.
            </p>
          </div>
          {hasPermission(member, 'expenses.manage') && (
            <button
              type="button"
              onClick={() => setShowExpModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('recordExpense')}
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                <th className="py-3 px-4 text-left font-medium">Category</th>
                <th className="py-3 px-4 text-left font-medium">Description</th>
                <th className="py-3 px-4 text-left font-medium">Method</th>
                <th className="py-3 px-4 text-right font-medium">Amount</th>
                <th className="py-3 px-4 text-center font-medium">{t('status')}</th>
                <th className="py-3 px-4 text-right font-medium">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    {t('noDataFound')}
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-3 px-4 font-semibold">{exp.category}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {exp.description || '—'} · {exp.recordedByName}
                    </td>
                    <td className="py-3 px-4 font-mono uppercase text-[11px]">{exp.paymentMethod}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {moneyFmt(exp.amount)}
                    </td>
                    <td className="py-3 px-4 text-center font-mono uppercase text-[11px]">
                      {exp.status}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {exp.status === 'pending' && hasPermission(member, 'expenses.approve', exp.branchId) && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleExpenseDecision(exp, 'approved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            {t('approve')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExpenseDecision(exp, 'rejected')}
                            className="px-2.5 py-1 rounded border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                          >
                            {t('reject')}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {showExpModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">{t('recordExpense')}</h3>
                <button type="button" onClick={() => setShowExpModal(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={(e) => void handleCreateExpense(e)} className="space-y-3 text-xs">
                <select
                  value={expBranchId}
                  onChange={(e) => setExpBranchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="text"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  placeholder="Category (Rent, Utilities, Logistics)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <input
                  required
                  type="number"
                  step="0.001"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as 'cash' | 'card' | 'bank_transfer')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="cash">{t('cash')}</option>
                  <option value="card">{t('card')}</option>
                  <option value="bank_transfer">{t('bankTransfer')}</option>
                </select>
                <textarea
                  rows={2}
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Description"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowExpModal(false)}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                  >
                    {t('save')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navPurchasing')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Purchase orders and partial/full goods receiving synced directly to warehouse inventory.
          </p>
        </div>
        {hasPermission(member, 'purchasing.manage') && (
          <button
            type="button"
            onClick={() => {
              setSupplierId(suppliers[0]?.id ?? '');
              setBranchId(branches[0]?.id ?? '');
              setWarehouseId(warehouses[0]?.id ?? '');
              setPoProductId(products[0]?.id ?? '');
              setShowPoModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('newPurchaseOrder')}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
              <th className="py-3 px-4 text-left font-medium">PO Number</th>
              <th className="py-3 px-4 text-left font-medium">Supplier</th>
              <th className="py-3 px-4 text-right font-medium">Items</th>
              <th className="py-3 px-4 text-right font-medium">Grand Total</th>
              <th className="py-3 px-4 text-center font-medium">{t('status')}</th>
              <th className="py-3 px-4 text-right font-medium">{t('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {purchases.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  {t('noDataFound')}
                </td>
              </tr>
            ) : (
              purchases.map((po) => (
                <tr key={po.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-3 px-4 font-mono font-semibold">{po.poNumber}</td>
                  <td className="py-3 px-4">{po.supplierName}</td>
                  <td className="py-3 px-4 text-right font-mono">{po.items.length}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                    {moneyFmt(po.grandTotal)}
                  </td>
                  <td className="py-3 px-4 text-center font-mono uppercase text-[11px]">{po.status}</td>
                  <td className="py-3 px-4 text-right">
                    {(po.status === 'ordered' || po.status === 'partial') &&
                      hasPermission(member, 'inventory.receive') && (
                        <button
                          type="button"
                          onClick={() => {
                            setReceivingPo(po);
                            const init: Record<string, string> = {};
                            for (const item of po.items) {
                              const rem = Decimal.max(
                                toDecimal(item.orderedQty).minus(toDecimal(item.receivedQty)),
                                0
                              );
                              init[item.productId] = rem.toString();
                            }
                            setReceiveQtys(init);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          {t('receiveGoods')}
                        </button>
                      )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create PO Modal */}
      {showPoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('newPurchaseOrder')}</h3>
              <button type="button" onClick={() => setShowPoModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreatePo(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-12 gap-2 items-end p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="col-span-5">
                  <label className="block mb-1 font-medium">Product</label>
                  <select
                    value={poProductId}
                    onChange={(e) => {
                      setPoProductId(e.target.value);
                      const p = products.find((x) => x.id === e.target.value);
                      if (p) setPoCost(p.purchasePrice);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block mb-1 font-medium">Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={poQty}
                    onChange={(e) => setPoQty(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div className="col-span-3">
                  <label className="block mb-1 font-medium">Unit Cost</label>
                  <input
                    type="number"
                    step="0.001"
                    value={poCost}
                    onChange={(e) => setPoCost(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <button
                    type="button"
                    onClick={addPoLine}
                    className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="space-y-1 max-h-40 overflow-y-auto">
                {poLines.map((line, i) => (
                  <div
                    key={`${line.productId}_${i}`}
                    className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800"
                  >
                    <span>
                      {line.name} × {line.orderedQty}
                    </span>
                    <span className="font-mono font-semibold">{moneyFmt(line.lineTotal)}</span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPoModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                >
                  {t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Goods Modal */}
      {receivingPo && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-base font-bold">
              {t('receiveGoods')} · {receivingPo.poNumber}
            </h3>
            <div className="space-y-2 text-xs">
              {receivingPo.items.map((item) => (
                <div key={item.productId} className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">{item.name}</div>
                    <div className="font-mono text-slate-500">
                      Ordered: {item.orderedQty} · Already received: {item.receivedQty}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={receiveQtys[item.productId] ?? '0'}
                    onChange={(e) =>
                      setReceiveQtys((prev) => ({ ...prev, [item.productId]: e.target.value }))
                    }
                    className="w-24 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-right bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceivingPo(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleReceiveGoods()}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
