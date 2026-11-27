import Decimal from 'decimal.js';
import { ArrowLeftRight, Download, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, toDecimal } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import { recordInventoryMovementTransaction } from '../services/posDatabase.ts';
import type {
  Branch,
  InventoryBalance,
  InventoryMovement,
  MovementType,
  Product,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';

interface InventoryViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  products: Product[];
  balances: InventoryBalance[];
  movements: InventoryMovement[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function InventoryView({
  t,
  tenant,
  member,
  branches,
  warehouses,
  products,
  balances,
  movements,
  onNotify,
}: InventoryViewProps) {
  const [tab, setTab] = useState<'balances' | 'ledger'>('balances');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [showMoveModal, setShowMoveModal] = useState(false);

  const [moveType, setMoveType] = useState<MovementType>('adjustment');
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [srcWarehouseId, setSrcWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [dstWarehouseId, setDstWarehouseId] = useState(warehouses[1]?.id ?? warehouses[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('Cycle count adjustment');
  const [batchNumber, setBatchNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const warehouseMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const moneyFmt = (val: string) =>
    formatMoney(val, tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const filteredBalances = useMemo(() => {
    return balances.filter(
      (b) => warehouseFilter === 'all' || b.warehouseId === warehouseFilter
    );
  }, [balances, warehouseFilter]);

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = productMap.get(productId);
    const srcWh = warehouseMap.get(srcWarehouseId);
    if (!prod || !srcWh) {
      onNotify('error', 'Select a valid product and warehouse.');
      return;
    }

    const permNeeded =
      moveType === 'transfer'
        ? 'inventory.transfer'
        : moveType === 'stock_count'
          ? 'inventory.count'
          : 'inventory.adjust';

    if (!hasPermission(member, permNeeded, srcWh.branchId)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }

    const dstWh = moveType === 'transfer' ? warehouseMap.get(dstWarehouseId) : undefined;
    setSubmitting(true);
    try {
      await recordInventoryMovementTransaction({
        tenantId: tenant.id,
        product: prod,
        warehouseId: srcWh.id,
        branchId: srcWh.branchId,
        destinationWarehouseId: dstWh?.id,
        destinationBranchId: dstWh?.branchId,
        movementType: moveType,
        quantity,
        reason,
        actorUid: member.uid,
        actorName: member.name,
        allowNegativeInventory: tenant.allowNegativeInventory,
        batchNumber: batchNumber || undefined,
        serialNumber: serialNumber || undefined,
        expirationDate: expirationDate || undefined,
      });
      setShowMoveModal(false);
      onNotify('success', 'Inventory movement recorded in ledger.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Inventory movement failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportLedger = () => {
    const rows = movements.map((m) => ({
      Reference: m.referenceNumber,
      Type: m.movementType,
      Product: m.productName ?? m.productId,
      Delta: m.quantityDelta,
      BalanceAfter: m.balanceAfter,
      SourceWarehouse: warehouseMap.get(m.sourceWarehouseId ?? '')?.name ?? '',
      DestinationWarehouse: warehouseMap.get(m.destinationWarehouseId ?? '')?.name ?? '',
      User: m.userName ?? m.userId,
      Reason: m.reason,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'InventoryLedger');
    XLSX.writeFile(wb, `roguebyte-inventory-ledger.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navInventory')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Every stock change is backed by an immutable inventory ledger movement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportLedger}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportExcel')}
          </button>
          <button
            type="button"
            onClick={() => {
              setProductId(products[0]?.id ?? '');
              setSrcWarehouseId(warehouses[0]?.id ?? '');
              setDstWarehouseId(warehouses[1]?.id ?? warehouses[0]?.id ?? '');
              setShowMoveModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('stockAdjustment')} / {t('stockTransfer')}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'balances'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t('stockBalances')} ({filteredBalances.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'ledger'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t('inventoryLedger')} ({movements.length})
          </button>
        </div>

        {tab === 'balances' && (
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="all">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({branchMap.get(w.branchId)?.code ?? w.code})
              </option>
            ))}
          </select>
        )}
      </div>

      {tab === 'balances' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">{t('productName')}</th>
                  <th className="py-3 px-4 text-left font-medium">Warehouse</th>
                  <th className="py-3 px-4 text-left font-medium">Batch / Expiry</th>
                  <th className="py-3 px-4 text-right font-medium">On Hand</th>
                  <th className="py-3 px-4 text-right font-medium">Reserved</th>
                  <th className="py-3 px-4 text-right font-medium">Valuation</th>
                </tr>
              </thead>
              <tbody>
                {filteredBalances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      {t('noDataFound')}
                    </td>
                  </tr>
                ) : (
                  filteredBalances.map((b) => {
                    const p = productMap.get(b.productId);
                    const wh = warehouseMap.get(b.warehouseId);
                    const qty = toDecimal(b.quantity);
                    const val = p ? qty.times(toDecimal(p.purchasePrice)) : new Decimal(0);
                    const low = p && qty.lte(p.minStock ?? 5);
                    return (
                      <tr key={b.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {p?.name ?? b.productId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">{p?.sku}</div>
                        </td>
                        <td className="py-3 px-4">
                          {wh?.name ?? b.warehouseId} · {branchMap.get(b.branchId)?.name ?? ''}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                          {b.batchNumber || b.expirationDate
                            ? `${b.batchNumber ?? ''} ${b.expirationDate ?? ''}`
                            : '—'}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                            low ? 'text-amber-600 dark:text-amber-400' : ''
                          }`}
                        >
                          {b.quantity} {p?.unit ?? ''}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                          {b.reservedQty}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {moneyFmt(val.toString())}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Reference</th>
                  <th className="py-3 px-4 text-left font-medium">Type</th>
                  <th className="py-3 px-4 text-left font-medium">{t('productName')}</th>
                  <th className="py-3 px-4 text-left font-medium">Route</th>
                  <th className="py-3 px-4 text-right font-medium">Delta</th>
                  <th className="py-3 px-4 text-right font-medium">Balance After</th>
                  <th className="py-3 px-4 text-left font-medium">Reason / User</th>
                </tr>
              </thead>
              <tbody>
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      {t('noDataFound')}
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-3 px-4 font-mono">{m.referenceNumber}</td>
                      <td className="py-3 px-4 uppercase font-mono text-[11px]">{m.movementType}</td>
                      <td className="py-3 px-4 font-medium">{m.productName ?? m.productId}</td>
                      <td className="py-3 px-4 text-slate-500">
                        {warehouseMap.get(m.sourceWarehouseId ?? '')?.code ?? '—'} →{' '}
                        {warehouseMap.get(m.destinationWarehouseId ?? '')?.code ?? '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                          toDecimal(m.quantityDelta).lt(0)
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {toDecimal(m.quantityDelta).gt(0) ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{m.balanceAfter}</td>
                      <td className="py-3 px-4">
                        <div>{m.reason}</div>
                        <div className="text-[11px] text-slate-500">{m.userName ?? m.userId}</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Movement Modal */}
      {showMoveModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4" />
                Record Inventory Ledger Movement
              </h3>
              <button type="button" onClick={() => setShowMoveModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRecordMovement(e)} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Operation Type</label>
                <select
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value as MovementType)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="adjustment">{t('stockAdjustment')} (+/-)</option>
                  <option value="transfer">{t('stockTransfer')}</option>
                  <option value="opening_stock">{t('openingStock')}</option>
                  <option value="stock_count">{t('stockCount')} (Set exact qty)</option>
                  <option value="reservation">Stock Reservation</option>
                </select>
              </div>

              <div>
                <label className="block font-medium mb-1">{t('productName')}</label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {products
                    .filter((p) => p.productType !== 'service')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">
                    {moveType === 'transfer' ? 'Source Warehouse' : 'Warehouse'}
                  </label>
                  <select
                    value={srcWarehouseId}
                    onChange={(e) => setSrcWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                </div>

                {moveType === 'transfer' && (
                  <div>
                    <label className="block font-medium mb-1">Destination Warehouse</label>
                    <select
                      value={dstWarehouseId}
                      onChange={(e) => setDstWarehouseId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-medium mb-1">
                    {moveType === 'stock_count' ? 'Counted Physical Qty' : 'Quantity (use - for deduction)'}
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Batch #"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
                <input
                  type="text"
                  placeholder="Serial #"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
                <input
                  type="date"
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Reason / Reference Note</label>
                <input
                  required
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMoveModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                >
                  {submitting ? t('processing') : t('confirm')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
