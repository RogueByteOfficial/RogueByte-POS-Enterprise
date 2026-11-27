import Decimal from 'decimal.js';
import { serverTimestamp } from 'firebase/firestore';
import {
  Banknote,
  Barcode,
  CreditCard,
  History,
  Landmark,
  Minus,
  PauseCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import {
  calculateCartTotals,
  calculatePaymentSummary,
  formatMoney,
  roundCurrency,
  toDecimal,
  type CartItemInput,
} from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  adjustRegisterCash,
  closeRegisterSession,
  completeSaleTransaction,
  openRegisterSession,
  processReturnTransaction,
  updateEntityDoc,
  writeAuditLog,
} from '../services/posDatabase.ts';
import type {
  Branch,
  Category,
  Customer,
  InventoryBalance,
  PaymentMethod,
  Product,
  Register,
  RegisterSession,
  ReturnLineItem,
  Sale,
  SalePayment,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';
import { PrintableInvoice } from './PrintableInvoice.tsx';

interface PosTerminalViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  registers: Register[];
  registerSessions: RegisterSession[];
  categories: Category[];
  products: Product[];
  balances: InventoryBalance[];
  customers: Customer[];
  sales: Sale[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PosTerminalView({
  t,
  tenant,
  member,
  branches,
  warehouses,
  registers,
  registerSessions,
  categories,
  products,
  balances,
  customers,
  sales,
  onNotify,
}: PosTerminalViewProps) {
  const [selectedBranchId, setSelectedBranchId] = useState<string>(branches[0]?.id ?? '');
  const branchWarehouses = useMemo(
    () => warehouses.filter((w) => w.branchId === selectedBranchId),
    [warehouses, selectedBranchId]
  );
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(branchWarehouses[0]?.id ?? '');
  const branchRegisters = useMemo(
    () => registers.filter((r) => r.branchId === selectedBranchId),
    [registers, selectedBranchId]
  );
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>(branchRegisters[0]?.id ?? '');

  useEffect(() => {
    if (!selectedBranchId && branches[0]) setSelectedBranchId(branches[0].id);
  }, [branches, selectedBranchId]);

  useEffect(() => {
    if (branchWarehouses.length > 0 && !branchWarehouses.some((w) => w.id === selectedWarehouseId)) {
      setSelectedWarehouseId(branchWarehouses[0].id);
    }
  }, [branchWarehouses, selectedWarehouseId]);

  useEffect(() => {
    if (branchRegisters.length > 0 && !branchRegisters.some((r) => r.id === selectedRegisterId)) {
      setSelectedRegisterId(branchRegisters[0].id);
    }
  }, [branchRegisters, selectedRegisterId]);

  const activeRegister = registers.find((r) => r.id === selectedRegisterId) ?? null;
  const activeSession =
    registerSessions.find(
      (s) => s.id === activeRegister?.activeSessionId && s.status === 'open'
    ) ?? null;

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<CartItemInput[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [orderDiscountPct, setOrderDiscountPct] = useState<string>('0');
  const [resumedSaleId, setResumedSaleId] = useState<string | undefined>(undefined);
  const [processing, setProcessing] = useState(false);

  // Modals
  const [showPayModal, setShowPayModal] = useState(false);
  const [payments, setPayments] = useState<SalePayment[]>([]);
  const [showHeldModal, setShowHeldModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [refundTarget, setRefundTarget] = useState<Sale | null>(null);
  const [refundQtyMap, setRefundQtyMap] = useState<Record<string, string>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [refundReason, setRefundReason] = useState('Customer return');
  const [printableSale, setPrintableSale] = useState<Sale | null>(null);

  // Register Shift Modals
  const [showOpenShift, setShowOpenShift] = useState(false);
  const [openingCashInput, setOpeningCashInput] = useState('100');
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [actualCashInput, setActualCashInput] = useState('0');
  const [showCashDrawerModal, setShowCashDrawerModal] = useState<'cash_in' | 'cash_out' | null>(null);
  const [drawerAmount, setDrawerAmount] = useState('0');
  const [drawerReason, setDrawerReason] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);

  const moneyFmt = (val?: string | number) =>
    formatMoney(val ?? '0', tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const stockMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of balances) {
      if (b.warehouseId === selectedWarehouseId) {
        map.set(b.productId, b.quantity);
      }
    }
    return map;
  }, [balances, selectedWarehouseId]);

  const productTypesMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of products) map[p.id] = p.productType;
    return map;
  }, [products]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeProducts, selectedCategoryId, searchTerm]);

  const totals = useMemo(
    () => calculateCartTotals(cart, orderDiscountPct, tenant.primaryCurrency),
    [cart, orderDiscountPct, tenant.primaryCurrency]
  );

  const paymentSummary = useMemo(
    () => calculatePaymentSummary(totals.grandTotal, payments, tenant.primaryCurrency),
    [totals.grandTotal, payments, tenant.primaryCurrency]
  );

  const heldSales = useMemo(() => sales.filter((s) => s.status === 'held'), [sales]);
  const recentSales = useMemo(() => sales.filter((s) => s.status !== 'held').slice(0, 40), [sales]);

  const addProductToCart = (p: Product) => {
    const currentStock = toDecimal(stockMap.get(p.id) ?? '0');
    const existingIdx = cart.findIndex((c) => c.productId === p.id);
    const nextQty = existingIdx >= 0 ? toDecimal(cart[existingIdx].quantity).plus(1) : new Decimal(1);

    if (!tenant.allowNegativeInventory && p.productType !== 'service' && nextQty.gt(currentStock)) {
      onNotify('error', `Insufficient stock for ${p.name} (${currentStock.toString()} available).`);
      return;
    }

    if (existingIdx >= 0) {
      setCart((prev) =>
        prev.map((item, idx) =>
          idx === existingIdx ? { ...item, quantity: nextQty.toString() } : item
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          quantity: '1',
          unitPrice: p.sellingPrice,
          purchasePrice: p.purchasePrice,
          discountPct: p.discountRulePct ?? '0',
          taxRate: p.taxRate,
        },
      ]);
    }
  };

  const handleBarcodeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim().toLowerCase();
    if (!q) return;
    const exactMatch = activeProducts.find(
      (p) => (p.barcode ?? '').toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (exactMatch) {
      addProductToCart(exactMatch);
      setSearchTerm('');
    } else if (filteredProducts.length === 1) {
      addProductToCart(filteredProducts[0]);
      setSearchTerm('');
    }
  };

  const openPaymentModal = () => {
    if (cart.length === 0) return;
    if (!hasPermission(member, 'pos.operate', selectedBranchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setPayments([{ method: 'cash', amount: totals.grandTotal }]);
    setShowPayModal(true);
  };

  const handleHoldSale = async () => {
    if (cart.length === 0) return;
    if (!hasPermission(member, 'pos.hold', selectedBranchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setProcessing(true);
    try {
      const cust = customers.find((c) => c.id === selectedCustomerId) ?? null;
      await completeSaleTransaction({
        tenant,
        branchId: selectedBranchId,
        warehouseId: selectedWarehouseId,
        registerId: activeRegister?.id,
        sessionId: activeSession?.id,
        cashierUid: member.uid,
        cashierName: member.name,
        customer: cust,
        items: totals.items,
        productTypes: productTypesMap,
        payments: [],
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        paidTotal: roundCurrency(0, tenant.primaryCurrency),
        changeDue: roundCurrency(0, tenant.primaryCurrency),
        costTotal: totals.costTotal,
        status: 'held',
        resumedFromHeldSaleId: resumedSaleId,
      });
      setCart([]);
      setOrderDiscountPct('0');
      setSelectedCustomerId('');
      setResumedSaleId(undefined);
      onNotify('info', 'Sale placed on hold.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to hold sale.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0) return;
    const cust = customers.find((c) => c.id === selectedCustomerId) ?? null;
    if (toDecimal(paymentSummary.balanceRemaining).gt(0) && !cust) {
      onNotify('error', 'Select a customer account to record a partial / credit balance sale.');
      return;
    }
    setProcessing(true);
    try {
      const sale = await completeSaleTransaction({
        tenant,
        branchId: selectedBranchId,
        warehouseId: selectedWarehouseId,
        registerId: activeRegister?.id,
        sessionId: activeSession?.id,
        cashierUid: member.uid,
        cashierName: member.name,
        customer: cust,
        items: totals.items,
        productTypes: productTypesMap,
        payments: payments.filter((p) => toDecimal(p.amount).gt(0)),
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        paidTotal: paymentSummary.paidTotal,
        changeDue: paymentSummary.changeDue,
        costTotal: totals.costTotal,
        status: 'completed',
        resumedFromHeldSaleId: resumedSaleId,
      });
      setShowPayModal(false);
      setCart([]);
      setOrderDiscountPct('0');
      setSelectedCustomerId('');
      setResumedSaleId(undefined);
      setPrintableSale(sale);
      onNotify('success', `Invoice ${sale.invoiceNumber} completed.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to complete sale.');
    } finally {
      setProcessing(false);
    }
  };

  const handleResumeHeld = (sale: Sale) => {
    setCart(
      sale.items.map((item) => ({
        productId: item.productId,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        purchasePrice: item.purchasePrice,
        discountPct: item.discountPct,
        taxRate: item.taxRate,
      }))
    );
    setSelectedCustomerId(sale.customerId ?? '');
    setResumedSaleId(sale.id);
    setShowHeldModal(false);
    onNotify('info', `Resumed ${sale.invoiceNumber}`);
  };

  const handleOpenShift = async () => {
    if (!activeRegister) return;
    if (!hasPermission(member, 'pos.register_open', selectedBranchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setProcessing(true);
    try {
      await openRegisterSession({
        tenantId: tenant.id,
        register: activeRegister,
        openingCash: openingCashInput,
        currency: tenant.primaryCurrency,
        actorUid: member.uid,
        actorName: member.name,
      });
      setShowOpenShift(false);
      onNotify('success', `${activeRegister.name} shift opened.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not open register.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCloseShift = async () => {
    if (!activeRegister || !activeSession) return;
    if (!hasPermission(member, 'pos.register_close', selectedBranchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setProcessing(true);
    try {
      const res = await closeRegisterSession({
        tenantId: tenant.id,
        register: activeRegister,
        session: activeSession,
        actualCash: actualCashInput,
        currency: tenant.primaryCurrency,
        actorUid: member.uid,
      });
      setShowCloseShift(false);
      onNotify(
        'success',
        `Register closed. Expected ${moneyFmt(res.expectedCash)} · Variance ${moneyFmt(res.cashDifference)}`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to close register.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCashDrawerAction = async () => {
    if (!activeSession || !showCashDrawerModal) return;
    setProcessing(true);
    try {
      await adjustRegisterCash({
        tenantId: tenant.id,
        session: activeSession,
        type: showCashDrawerModal,
        amount: drawerAmount,
        currency: tenant.primaryCurrency,
        actorUid: member.uid,
        reason: drawerReason || 'Drawer cash adjustment',
      });
      setShowCashDrawerModal(null);
      setDrawerAmount('0');
      setDrawerReason('');
      onNotify('success', 'Cash drawer updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update cash drawer.');
    } finally {
      setProcessing(false);
    }
  };

  const handleProcessRefund = async () => {
    if (!refundTarget) return;
    if (!hasPermission(member, 'pos.refund', refundTarget.branchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    const itemsToReturn: ReturnLineItem[] = [];
    let totalRefund = new Decimal(0);

    for (const line of refundTarget.items) {
      const qty = toDecimal(refundQtyMap[line.productId] ?? '0');
      if (qty.lte(0)) continue;
      if (qty.gt(toDecimal(line.quantity))) {
        onNotify('error', `Return quantity for ${line.name} exceeds sold quantity.`);
        return;
      }
      const ratio = qty.div(toDecimal(line.quantity));
      const lineRefund = toDecimal(line.lineTotal).times(ratio);
      totalRefund = totalRefund.plus(lineRefund);
      itemsToReturn.push({
        productId: line.productId,
        name: line.name,
        quantity: qty.toString(),
        unitPrice: line.unitPrice,
        taxRate: line.taxRate,
        refundLineTotal: roundCurrency(lineRefund, tenant.primaryCurrency),
      });
    }

    if (itemsToReturn.length === 0) {
      onNotify('error', 'Select at least one item quantity to refund.');
      return;
    }

    const isFull = refundTarget.items.every((line) =>
      toDecimal(refundQtyMap[line.productId] ?? '0').eq(toDecimal(line.quantity))
    );

    setProcessing(true);
    try {
      const ret = await processReturnTransaction({
        tenant,
        sale: refundTarget,
        itemsToReturn,
        productTypes: productTypesMap,
        refundMethod,
        refundTotal: totalRefund.toString(),
        reason: refundReason,
        actorUid: member.uid,
        actorName: member.name,
        isFullRefund: isFull,
      });
      setRefundTarget(null);
      onNotify('success', `Return ${ret.returnNumber} processed (${moneyFmt(ret.refundTotal)}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Refund failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCancelInvoice = async (sale: Sale) => {
    if (!hasPermission(member, 'pos.cancel_invoice', sale.branchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    try {
      await updateEntityDoc(tenant.id, 'sales', sale.id, {
        status: 'cancelled',
        notes: 'Cancelled by authorized manager',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        tenantId: tenant.id,
        actorUid: member.uid,
        actorEmail: member.email,
        action: 'INVOICE_CANCELLED',
        entityType: 'sale',
        entityId: sale.id,
        details: `Cancelled invoice ${sale.invoiceNumber}`,
      });
      onNotify('info', `Invoice ${sale.invoiceNumber} cancelled.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to cancel invoice.');
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        void handleHoldSale();
      } else if (e.key === 'F8') {
        e.preventDefault();
        openPaymentModal();
      } else if (e.key === 'Escape') {
        setShowPayModal(false);
        setShowHeldModal(false);
        setShowHistoryModal(false);
        setRefundTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="space-y-4">
      {/* Register & Location Control Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>

          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
          >
            {branchWarehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.code})
              </option>
            ))}
          </select>

          <select
            value={selectedRegisterId}
            onChange={(e) => setSelectedRegisterId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
          >
            {branchRegisters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.status === 'open' ? 'Open' : 'Closed'}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSession ? (
            <>
              <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 px-2">
                Drawer: {moneyFmt(activeSession.expectedCash ?? activeSession.openingCash)}
              </span>
              <button
                type="button"
                onClick={() => setShowCashDrawerModal('cash_in')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                {t('cashInOut')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActualCashInput(activeSession.expectedCash ?? activeSession.openingCash);
                  setShowCloseShift(true);
                }}
                className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap cursor-pointer"
              >
                {t('closeRegister')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!activeRegister}
              onClick={() => setShowOpenShift(true)}
              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {t('openRegister')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowHeldModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <PauseCircle className="w-3.5 h-3.5" />
            {t('heldSales')} ({heldSales.length})
          </button>

          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            {t('returnsAndRefunds')}
          </button>
        </div>
      </div>

      {!activeSession && (
        <div className="px-4 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
          {t('registerClosedBanner')}
        </div>
      )}

      {/* Main Split: Catalog Grid + Shopping Cart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Product Selection Panel */}
        <div className="lg:col-span-7 xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <form onSubmit={handleBarcodeSearchSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`${t('searchPlaceholder')} (F2)`}
                className="w-full ps-9 pe-9 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <Barcode className="w-4 h-4 text-slate-400 absolute end-3 top-1/2 -translate-y-1/2" />
            </div>
          </form>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedCategoryId === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {t('allCategories')}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedCategoryId === cat.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              {t('noDataFound')}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 max-h-[600px] overflow-y-auto pe-1">
              {filteredProducts.map((p) => {
                const stockQty = stockMap.get(p.id) ?? '0';
                const outOfStock = p.productType !== 'service' && toDecimal(stockQty).lte(0);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p)}
                    className="text-start p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 dark:hover:border-blue-500 transition-colors flex flex-col justify-between min-h-[112px] cursor-pointer"
                  >
                    <div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {p.sku} · {p.categoryName ?? p.productType}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                        {p.name}
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums text-sm font-bold text-blue-700 dark:text-blue-400">
                        {moneyFmt(p.sellingPrice)}
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          outOfStock ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {p.productType === 'service' ? 'SVC' : `${stockQty} ${p.unit}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart & Checkout Panel */}
        <div className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('cartTitle')} ({cart.length})
            </h2>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setResumedSaleId(undefined);
                }}
                className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
              >
                {t('clearCart')}
              </button>
            )}
          </div>

          <div className="py-3 border-b border-slate-200 dark:border-slate-800">
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="">{t('walkInCustomer')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code}) · {c.loyaltyPoints} pts
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-h-[240px] max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {cart.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-4">
                {t('cartEmpty')}
              </div>
            ) : (
              totals.items.map((line, idx) => (
                <div key={line.productId} className="py-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {line.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {moneyFmt(line.unitPrice)} × {line.quantity} {line.unit}
                        {Number(line.taxRate) > 0 ? ` · Tax ${line.taxRate}%` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {moneyFmt(line.lineTotal)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((c, i) =>
                                i === idx
                                  ? { ...c, quantity: Decimal.max(toDecimal(c.quantity).minus(1), 0).toString() }
                                  : c
                              )
                              .filter((c) => toDecimal(c.quantity).gt(0))
                          )
                        }
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step={productTypesMap[line.productId] === 'weighted' ? '0.05' : '1'}
                        min="0.01"
                        value={cart[idx]?.quantity ?? '1'}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, quantity: e.target.value || '1' } : c))
                          )
                        }
                        className="w-16 h-8 text-center font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, quantity: toDecimal(c.quantity).plus(1).toString() } : c
                            )
                          )
                        }
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {hasPermission(member, 'pos.discount', selectedBranchId) && (
                        <label className="flex items-center gap-1 text-[11px] text-slate-500">
                          <span>Disc%</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={cart[idx]?.discountPct ?? '0'}
                            onChange={(e) =>
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, discountPct: e.target.value || '0' } : c
                                )
                              )
                            }
                            className="w-12 h-7 px-1.5 text-center font-mono text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove line item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            {hasPermission(member, 'pos.discount', selectedBranchId) && (
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">{t('orderDiscountPct')}</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={orderDiscountPct}
                  onChange={(e) => setOrderDiscountPct(e.target.value || '0')}
                  className="w-20 px-2 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            )}

            <div className="flex justify-between text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>{t('subtotal')}</span>
              <span>{moneyFmt(totals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>{t('discount')}</span>
              <span>-{moneyFmt(totals.discountTotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>{t('tax')}</span>
              <span>{moneyFmt(totals.taxTotal)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums">
              <span>{t('grandTotal')}</span>
              <span>{moneyFmt(totals.grandTotal)}</span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2">
              <button
                type="button"
                disabled={cart.length === 0 || processing}
                onClick={() => void handleHoldSale()}
                className="py-3 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {t('holdSale')} (F4)
              </button>
              <button
                type="button"
                disabled={cart.length === 0 || processing}
                onClick={openPaymentModal}
                className="col-span-2 py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {t('payNow')} (F8)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Split & Multi-Method Payment Modal */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('payNow')}</h3>
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono tabular-nums">
              <span className="text-xs text-slate-500">{t('grandTotal')}</span>
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {moneyFmt(totals.grandTotal)}
              </span>
            </div>

            <div className="space-y-3 max-h-60 overflow-y-auto">
              {payments.map((pay, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={pay.method}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, method: e.target.value as PaymentMethod } : p
                        )
                      )
                    }
                    className="col-span-5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="cash">{t('cash')}</option>
                    <option value="card">{t('card')}</option>
                    <option value="bank_transfer">{t('bankTransfer')}</option>
                    <option value="store_credit">{t('storeCredit')}</option>
                  </select>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={pay.amount}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, amount: e.target.value } : p))
                      )
                    }
                    className="col-span-5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-right"
                  />
                  <button
                    type="button"
                    disabled={payments.length === 1}
                    onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 p-2 text-slate-400 hover:text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['cash', Banknote, t('cash')],
                  ['card', CreditCard, t('card')],
                  ['bank_transfer', Landmark, t('bankTransfer')],
                  ['store_credit', Wallet, t('storeCredit')],
                ] as const
              ).map(([method, Icon, label]) => (
                <button
                  key={method}
                  type="button"
                  onClick={() =>
                    setPayments((prev) => [
                      ...prev,
                      { method, amount: paymentSummary.balanceRemaining },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5" />
                  + {label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-500">{t('paidTotal')}</span>
                <span className="font-semibold">{moneyFmt(paymentSummary.paidTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t('balanceRemaining')}</span>
                <span className={toDecimal(paymentSummary.balanceRemaining).gt(0) ? 'text-amber-600 font-semibold' : ''}>
                  {moneyFmt(paymentSummary.balanceRemaining)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-emerald-700 dark:text-emerald-400">
                <span>{t('changeDue')}</span>
                <span>{moneyFmt(paymentSummary.changeDue)}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCompleteSale()}
                className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {processing ? t('processing') : t('completeSale')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Open Shift Modal */}
      {showOpenShift && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('openRegister')}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t('openingCash')} ({tenant.primaryCurrency})
              </label>
              <input
                type="number"
                step="0.001"
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowOpenShift(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleOpenShift()}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close Shift Modal */}
      {showCloseShift && activeSession && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('closeRegister')}</h3>
            <div className="space-y-1.5 text-xs font-mono tabular-nums p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="flex justify-between">
                <span>Opening Cash</span>
                <span>{moneyFmt(activeSession.openingCash)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cash Sales</span>
                <span>{moneyFmt(activeSession.cashSales ?? '0')}</span>
              </div>
              <div className="flex justify-between">
                <span>Card / Transfer</span>
                <span>
                  {moneyFmt(
                    toDecimal(activeSession.cardSales ?? '0')
                      .plus(toDecimal(activeSession.transferSales ?? '0'))
                      .toString()
                  )}
                </span>
              </div>
              <div className="flex justify-between font-bold pt-1 border-t border-slate-200 dark:border-slate-800">
                <span>{t('expectedCash')}</span>
                <span>{moneyFmt(activeSession.expectedCash ?? activeSession.openingCash)}</span>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t('actualCashCount')}
              </label>
              <input
                type="number"
                step="0.001"
                value={actualCashInput}
                onChange={(e) => setActualCashInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCloseShift(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCloseShift()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                {t('closeRegister')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cash In / Out Modal */}
      {showCashDrawerModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('cashInOut')}</h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCashDrawerModal('cash_in')}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  showCashDrawerModal === 'cash_in'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Cash In (+)
              </button>
              <button
                type="button"
                onClick={() => setShowCashDrawerModal('cash_out')}
                className={`flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  showCashDrawerModal === 'cash_out'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800'
                }`}
              >
                Cash Out (-)
              </button>
            </div>
            <input
              type="number"
              step="0.001"
              value={drawerAmount}
              onChange={(e) => setDrawerAmount(e.target.value)}
              placeholder="Amount"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm"
            />
            <input
              type="text"
              value={drawerReason}
              onChange={(e) => setDrawerReason(e.target.value)}
              placeholder="Reason (e.g., Petty cash / bank drop)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCashDrawerModal(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCashDrawerAction()}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                {t('save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held Sales Modal */}
      {showHeldModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('heldSales')}</h3>
              <button type="button" onClick={() => setShowHeldModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {heldSales.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">{t('noDataFound')}</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {heldSales.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-mono text-xs font-semibold">{s.invoiceNumber}</div>
                      <div className="text-xs text-slate-500">
                        {s.customerName} · {s.items.length} items · {moneyFmt(s.grandTotal)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResumeHeld(s)}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {t('resumeSale')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sales History & Refunds Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl p-6 space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('returnsAndRefunds')}</h3>
              <button type="button" onClick={() => setShowHistoryModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 text-left">Invoice</th>
                    <th className="py-2 text-left">Customer</th>
                    <th className="py-2 text-right">Total</th>
                    <th className="py-2 text-center">Status</th>
                    <th className="py-2 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recentSales.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-2.5 font-mono font-semibold">{s.invoiceNumber}</td>
                      <td className="py-2.5">{s.customerName ?? t('walkInCustomer')}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{moneyFmt(s.grandTotal)}</td>
                      <td className="py-2.5 text-center uppercase font-mono text-[11px]">{s.status}</td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setPrintableSale(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          {t('reprintReceipt')}
                        </button>
                        {(s.status === 'completed' || s.status === 'partial_refund') && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundTarget(s);
                              const init: Record<string, string> = {};
                              for (const item of s.items) init[item.productId] = item.quantity;
                              setRefundQtyMap(init);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t('refundInvoice')}
                          </button>
                        )}
                        {s.status === 'completed' && hasPermission(member, 'pos.cancel_invoice', s.branchId) && (
                          <button
                            type="button"
                            onClick={() => void handleCancelInvoice(s)}
                            className="px-2.5 py-1 rounded border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                          >
                            {t('cancelInvoice')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Refund Item Selection Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-base font-bold">
              {t('refundInvoice')} · {refundTarget.invoiceNumber}
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {refundTarget.items.map((item) => (
                <div key={item.productId} className="flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold">{item.name}</div>
                    <div className="font-mono text-slate-500">Sold: {item.quantity}</div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max={item.quantity}
                    step="1"
                    value={refundQtyMap[item.productId] ?? '0'}
                    onChange={(e) =>
                      setRefundQtyMap((prev) => ({ ...prev, [item.productId]: e.target.value }))
                    }
                    className="w-20 px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-right bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              >
                <option value="cash">{t('cash')}</option>
                <option value="card">{t('card')}</option>
                <option value="bank_transfer">{t('bankTransfer')}</option>
                <option value="store_credit">{t('storeCredit')}</option>
              </select>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Reason"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleProcessRefund()}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {printableSale && (
        <PrintableInvoice
          tenant={tenant}
          sale={printableSale}
          onClose={() => setPrintableSale(null)}
        />
      )}
    </div>
  );
}
