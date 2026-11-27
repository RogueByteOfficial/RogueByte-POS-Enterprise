import { History, Plus, QrCode, Search, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useMemo, useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, roundCurrency, toDecimal } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  createEntityDoc,
  deleteEntityDoc,
  makeId,
  saveProductWithHistory,
  updateEntityDoc,
} from '../services/posDatabase.ts';
import type {
  Branch,
  Category,
  InventoryBalance,
  PriceHistory,
  Product,
  ProductType,
  Supplier,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';
import { serverTimestamp } from 'firebase/firestore';

interface ProductsViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  categories: Category[];
  suppliers: Supplier[];
  products: Product[];
  balances: InventoryBalance[];
  priceHistory: PriceHistory[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function ProductsView({
  t,
  tenant,
  member,
  branches,
  warehouses,
  categories,
  suppliers,
  products,
  balances,
  priceHistory,
  onNotify,
}: ProductsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showPriceHistory, setShowPriceHistory] = useState<Product | null>(null);
  const [qrPreview, setQrPreview] = useState<{ product: Product; url: string } | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Form states
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [productType, setProductType] = useState<ProductType>('simple');
  const [unit, setUnit] = useState('pcs');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [minSellingPrice, setMinSellingPrice] = useState('0');
  const [taxRate, setTaxRate] = useState('5.00');
  const [discountRulePct, setDiscountRulePct] = useState('0');
  const [variantLabel, setVariantLabel] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [minStock, setMinStock] = useState(5);
  const [maxStock, setMaxStock] = useState(200);
  const [trackBatch, setTrackBatch] = useState(false);
  const [trackSerial, setTrackSerial] = useState(false);
  const [openingQty, setOpeningQty] = useState('0');
  const [saving, setSaving] = useState(false);

  const moneyFmt = (val: string) =>
    formatMoney(val, tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const stockTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of balances) {
      map.set(b.productId, (map.get(b.productId) ?? 0) + toDecimal(b.quantity).toNumber());
    }
    return map;
  }, [balances]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q) ||
        (p.brand ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, statusFilter, categoryFilter, search]);

  const openCreateModal = () => {
    setEditing(null);
    setSku(`RB-${Math.floor(10000 + Math.random() * 89999)}`);
    setBarcode(`629${Math.floor(1000000000 + Math.random() * 8999999999)}`);
    setName('');
    setCategoryId(categories[0]?.id ?? '');
    setBrand('');
    setSupplierId(suppliers[0]?.id ?? '');
    setProductType('simple');
    setUnit('pcs');
    setPurchasePrice(roundCurrency(10, tenant.primaryCurrency));
    setSellingPrice(roundCurrency(18, tenant.primaryCurrency));
    setWholesalePrice(roundCurrency(15, tenant.primaryCurrency));
    setMinSellingPrice(roundCurrency(11, tenant.primaryCurrency));
    setTaxRate(tenant.defaultTaxRate ?? '5.00');
    setDiscountRulePct('0');
    setVariantLabel('');
    setSize('');
    setColor('');
    setMinStock(5);
    setMaxStock(200);
    setTrackBatch(false);
    setTrackSerial(false);
    setOpeningQty('0');
    setShowForm(true);
  };

  const openEditModal = (p: Product) => {
    setEditing(p);
    setSku(p.sku);
    setBarcode(p.barcode ?? '');
    setName(p.name);
    setCategoryId(p.categoryId ?? '');
    setBrand(p.brand ?? '');
    setSupplierId(p.supplierId ?? '');
    setProductType(p.productType);
    setUnit(p.unit);
    setPurchasePrice(p.purchasePrice);
    setSellingPrice(p.sellingPrice);
    setWholesalePrice(p.wholesalePrice ?? p.sellingPrice);
    setMinSellingPrice(p.minSellingPrice ?? p.purchasePrice);
    setTaxRate(p.taxRate);
    setDiscountRulePct(p.discountRulePct ?? '0');
    setVariantLabel(p.variantLabel ?? '');
    setSize(p.size ?? '');
    setColor(p.color ?? '');
    setMinStock(p.minStock ?? 5);
    setMaxStock(p.maxStock ?? 200);
    setTrackBatch(Boolean(p.trackBatch));
    setTrackSerial(Boolean(p.trackSerial));
    setOpeningQty('0');
    setShowForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, editing ? 'products.edit' : 'products.create')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    if (
      editing &&
      (editing.sellingPrice !== roundCurrency(sellingPrice, tenant.primaryCurrency) ||
        editing.purchasePrice !== roundCurrency(purchasePrice, tenant.primaryCurrency)) &&
      !hasPermission(member, 'products.price_change')
    ) {
      onNotify('error', 'You do not have permission to alter product prices.');
      return;
    }

    setSaving(true);
    try {
      const cat = categories.find((c) => c.id === categoryId);
      const defaultWh = warehouses.find((w) => w.isDefault) ?? warehouses[0];
      const defaultBr = branches[0];
      await saveProductWithHistory({
        tenantId: tenant.id,
        currency: tenant.primaryCurrency,
        actorUid: member.uid,
        actorName: member.name,
        existing: editing,
        data: {
          sku: sku.trim(),
          barcode: barcode.trim(),
          name: name.trim(),
          description: '',
          categoryId: cat?.id ?? '',
          categoryName: cat?.name ?? '',
          brand: brand.trim(),
          supplierId: supplierId || '',
          productType,
          unit: unit.trim() || 'pcs',
          purchasePrice,
          sellingPrice,
          wholesalePrice,
          minSellingPrice,
          taxRate,
          discountRulePct,
          variantLabel: variantLabel.trim(),
          size: size.trim(),
          color: color.trim(),
          trackBatch,
          trackSerial,
          minStock: Number(minStock) || 0,
          maxStock: Number(maxStock) || 0,
          status: editing?.status ?? 'active',
        },
        initialStock:
          !editing && defaultWh && defaultBr
            ? { warehouseId: defaultWh.id, branchId: defaultBr.id, quantity: openingQty }
            : undefined,
      });
      setShowForm(false);
      onNotify('success', editing ? 'Product updated.' : 'Product created.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    const catId = makeId('cat');
    try {
      await createEntityDoc(tenant.id, 'categories', catId, {
        id: catId,
        tenantId: tenant.id,
        name: newCategoryName.trim(),
        code: newCategoryName.trim().slice(0, 4).toUpperCase(),
        createdAt: serverTimestamp(),
      });
      setCategoryId(catId);
      setNewCategoryName('');
      onNotify('success', 'Category added.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add category.');
    }
  };

  const showQrForProduct = async (p: Product) => {
    const url = await QRCode.toDataURL(p.barcode || p.sku, { width: 180, margin: 1 });
    setQrPreview({ product: p, url });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navProducts')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {products.length} total SKUs · Exact decimal pricing ({tenant.primaryCurrency})
          </p>
        </div>

        {hasPermission(member, 'products.create') && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('addProduct')}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
        >
          <option value="all">{t('allCategories')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {(['active', 'archived', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                <th className="py-3 px-4 text-left font-medium">{t('sku')}</th>
                <th className="py-3 px-4 text-left font-medium">{t('productName')}</th>
                <th className="py-3 px-4 text-left font-medium">{t('category')}</th>
                <th className="py-3 px-4 text-right font-medium">{t('purchasePrice')}</th>
                <th className="py-3 px-4 text-right font-medium">{t('sellingPrice')}</th>
                <th className="py-3 px-4 text-right font-medium">Margin</th>
                <th className="py-3 px-4 text-right font-medium">Stock</th>
                <th className="py-3 px-4 text-right font-medium">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    {t('noDataFound')}
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const cost = toDecimal(p.purchasePrice);
                  const sell = toDecimal(p.sellingPrice);
                  const marginPct = sell.gt(0) ? sell.minus(cost).div(sell).times(100).toFixed(1) : '0.0';
                  const stock = stockTotals.get(p.id) ?? 0;
                  return (
                    <tr
                      key={p.id}
                      className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                        <div>{p.sku}</div>
                        <div className="text-[10px] text-slate-400">{p.barcode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.productType} · {p.unit}
                          {p.size || p.color ? ` · ${[p.size, p.color].filter(Boolean).join('/')}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {p.categoryName || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {moneyFmt(p.purchasePrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {moneyFmt(p.sellingPrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {marginPct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {p.productType === 'service' ? 'Service' : `${stock} ${p.unit}`}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => void showQrForProduct(p)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="QR / Barcode"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPriceHistory(p)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title={t('priceHistory')}
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {hasPermission(member, 'products.edit') && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                        {hasPermission(member, 'products.edit') && (
                          <button
                            type="button"
                            onClick={() =>
                              void updateEntityDoc(tenant.id, 'products', p.id, {
                                status: p.status === 'active' ? 'archived' : 'active',
                                updatedAt: serverTimestamp(),
                              })
                            }
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            {p.status === 'active' ? t('archiveProduct') : t('restoreProduct')}
                          </button>
                        )}
                        {hasPermission(member, 'products.delete') && stock === 0 && (
                          <button
                            type="button"
                            onClick={() => void deleteEntityDoc(tenant.id, 'products', p.id)}
                            className="px-2.5 py-1 rounded border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                          >
                            {t('deleteProduct')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl p-6 space-y-4 my-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {editing ? t('editProduct') : t('addProduct')}
              </h3>
              <button type="button" onClick={() => setShowForm(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveProduct(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">{t('productName')}</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('sku')}</label>
                  <input
                    required
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('barcode')}</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('productType')}</label>
                  <select
                    value={productType}
                    onChange={(e) => setProductType(e.target.value as ProductType)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="simple">Simple Product</option>
                    <option value="variable">Variable Product</option>
                    <option value="composite">Composite Product</option>
                    <option value="bundle">Bundle</option>
                    <option value="service">Service</option>
                    <option value="weighted">Weighted / Bulk</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('category')}</label>
                  <div className="flex gap-1.5">
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">Quick Add Category</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="New category..."
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCreateCategory()}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('brand')}</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('unit')}</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="pcs, kg, L, m, box"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('purchasePrice')}</label>
                  <input
                    type="number"
                    step="0.001"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('sellingPrice')}</label>
                  <input
                    type="number"
                    step="0.001"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('wholesalePrice')}</label>
                  <input
                    type="number"
                    step="0.001"
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('taxRate')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Size / Color</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Size"
                      value={size}
                      onChange={(e) => setSize(e.target.value)}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                    <input
                      type="text"
                      placeholder="Color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('minStock')} / {t('maxStock')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={minStock}
                      onChange={(e) => setMinStock(Number(e.target.value))}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                    <input
                      type="number"
                      value={maxStock}
                      onChange={(e) => setMaxStock(Number(e.target.value))}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </div>
                </div>
                {!editing && productType !== 'service' && (
                  <div>
                    <label className="block font-medium mb-1">{t('openingStock')}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={openingQty}
                      onChange={(e) => setOpeningQty(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={trackBatch} onChange={(e) => setTrackBatch(e.target.checked)} />
                  <span>Track Batch & Expiration</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={trackSerial} onChange={(e) => setTrackSerial(e.target.checked)} />
                  <span>Track Serial Numbers</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                >
                  {saving ? t('processing') : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Price History Modal */}
      {showPriceHistory && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {t('priceHistory')} · {showPriceHistory.name}
              </h3>
              <button type="button" onClick={() => setShowPriceHistory(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {priceHistory.filter((h) => h.productId === showPriceHistory.id).length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No price changes recorded yet.</p>
              ) : (
                priceHistory
                  .filter((h) => h.productId === showPriceHistory.id)
                  .map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex justify-between"
                    >
                      <div>
                        <div className="font-semibold">{h.changedByName ?? h.changedByUid}</div>
                        <div className="text-slate-500">{h.reason}</div>
                      </div>
                      <div className="font-mono text-right">
                        <div>
                          Sell: {moneyFmt(h.oldSellingPrice)} → {moneyFmt(h.newSellingPrice)}
                        </div>
                        {h.oldPurchasePrice && h.newPurchasePrice && (
                          <div className="text-slate-500">
                            Cost: {moneyFmt(h.oldPurchasePrice)} → {moneyFmt(h.newPurchasePrice)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* QR Label Preview */}
      {qrPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xs p-6 text-center space-y-3">
            <h3 className="text-sm font-bold">{qrPreview.product.name}</h3>
            <img src={qrPreview.url} alt="Product QR Code" className="w-40 h-40 mx-auto border border-slate-200 p-2 bg-white" />
            <div className="font-mono text-xs text-slate-600 dark:text-slate-300">
              {qrPreview.product.barcode || qrPreview.product.sku} · {moneyFmt(qrPreview.product.sellingPrice)}
            </div>
            <button
              type="button"
              onClick={() => setQrPreview(null)}
              className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
            >
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
