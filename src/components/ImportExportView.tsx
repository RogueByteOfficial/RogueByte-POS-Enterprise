import { serverTimestamp } from 'firebase/firestore';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useState } from 'react';
import * as XLSX from 'xlsx';
import { auth } from '../lib/firebase.ts';
import type { TranslationKey } from '../lib/i18n.ts';
import { roundCurrency, toDecimal } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  createEntityDoc,
  makeId,
  recordInventoryMovementTransaction,
  saveProductWithHistory,
} from '../services/posDatabase.ts';
import type {
  Branch,
  Customer,
  InventoryBalance,
  Product,
  PurchaseOrder,
  Sale,
  Supplier,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';

interface ImportExportViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  products: Product[];
  balances: InventoryBalance[];
  customers: Customer[];
  suppliers: Supplier[];
  sales: Sale[];
  purchases: PurchaseOrder[];
  members: TenantMember[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type ImportTarget = 'products' | 'customers' | 'suppliers' | 'opening_stock';

export function ImportExportView({
  t,
  tenant,
  member,
  branches,
  warehouses,
  products,
  balances,
  customers,
  suppliers,
  sales,
  purchases,
  members,
  onNotify,
}: ImportExportViewProps) {
  const [target, setTarget] = useState<ImportTarget>('products');
  const [step, setStep] = useState<number>(1);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validCount, setValidCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [reportText, setReportText] = useState<string | null>(null);

  const requiredFields: Record<ImportTarget, string[]> = {
    products: ['sku', 'name', 'sellingPrice'],
    customers: ['code', 'name'],
    suppliers: ['code', 'name'],
    opening_stock: ['sku', 'quantity'],
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!hasPermission(member, 'import_export.run')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = reader.result as ArrayBuffer;
        const bytes = new Uint8Array(result);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        const fileBase64 = btoa(binary);
        const token = await auth.currentUser?.getIdToken();

        const resp = await fetch('/api/import/parse', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token ?? ''}`,
          },
          body: JSON.stringify({ fileName: file.name, fileBase64 }),
        });
        const data = (await resp.json()) as {
          headers?: string[];
          rows?: Record<string, unknown>[];
          error?: string;
        };
        if (!resp.ok) throw new Error(data.error ?? 'Failed to parse file.');

        const hdrs = data.headers ?? [];
        const rows = data.rows ?? [];
        setHeaders(hdrs);
        setRawRows(rows);
        const autoMap: Record<string, string> = {};
        for (const req of requiredFields[target]) {
          const matched = hdrs.find((h) => h.toLowerCase().includes(req.toLowerCase()));
          if (matched) autoMap[req] = matched;
        }
        setColMap(autoMap);
        setValidationErrors([]);
        setReportText(null);
        setStep(4);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'File upload failed.');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const validateRows = () => {
    const errs: string[] = [];
    let valid = 0;
    rawRows.forEach((row, idx) => {
      const missing: string[] = [];
      for (const req of requiredFields[target]) {
        const mappedHeader = colMap[req];
        const val = mappedHeader ? String(row[mappedHeader] ?? '').trim() : '';
        if (!val) missing.push(req);
      }
      if (missing.length > 0) {
        errs.push(`Row ${idx + 2}: missing ${missing.join(', ')}`);
      } else {
        if (target === 'opening_stock') {
          const skuVal = String(row[colMap.sku] ?? '').trim();
          const exists = products.some((p) => p.sku === skuVal);
          if (!exists) {
            errs.push(`Row ${idx + 2}: SKU "${skuVal}" does not exist in catalog.`);
            return;
          }
        }
        valid += 1;
      }
    });
    setValidationErrors(errs);
    setValidCount(valid);
    setStep(6);
  };

  const executeImport = async () => {
    if (validationErrors.length > 0) {
      onNotify('error', 'Resolve validation errors before confirming import.');
      return;
    }
    setImporting(true);
    let imported = 0;
    try {
      const defaultWh = warehouses.find((w) => w.isDefault) ?? warehouses[0];
      const defaultBr = branches[0];

      for (const row of rawRows) {
        if (target === 'products') {
          const sku = String(row[colMap.sku] ?? '').trim();
          const name = String(row[colMap.name] ?? '').trim();
          const sellingPrice = String(row[colMap.sellingPrice] ?? '0').trim();
          const purchasePrice = String(row.purchasePrice ?? row['Purchase Price'] ?? '0').trim() || '0';
          const openingStock = String(row.openingStock ?? row['Opening Stock'] ?? '0').trim();
          await saveProductWithHistory({
            tenantId: tenant.id,
            currency: tenant.primaryCurrency,
            actorUid: member.uid,
            actorName: member.name,
            data: {
              sku,
              barcode: String(row.barcode ?? '').trim(),
              name,
              categoryName: String(row.category ?? '').trim(),
              brand: String(row.brand ?? '').trim(),
              productType: 'simple',
              unit: String(row.unit ?? 'pcs').trim() || 'pcs',
              purchasePrice: roundCurrency(purchasePrice, tenant.primaryCurrency),
              sellingPrice: roundCurrency(sellingPrice, tenant.primaryCurrency),
              taxRate: String(row.taxRate ?? tenant.defaultTaxRate ?? '5.00'),
              minStock: Number(row.minStock ?? 5) || 5,
              maxStock: 200,
              status: 'active',
            },
            initialStock:
              defaultWh && defaultBr && toDecimal(openingStock).gt(0)
                ? { warehouseId: defaultWh.id, branchId: defaultBr.id, quantity: openingStock }
                : undefined,
          });
          imported += 1;
        } else if (target === 'customers') {
          const id = makeId('cust');
          await createEntityDoc(tenant.id, 'customers', id, {
            id,
            tenantId: tenant.id,
            code: String(row[colMap.code] ?? '').trim(),
            name: String(row[colMap.name] ?? '').trim(),
            phone: String(row.phone ?? ''),
            email: String(row.email ?? ''),
            groupName: String(row.groupName ?? 'Retail'),
            loyaltyPoints: 0,
            creditLimit: roundCurrency(String(row.creditLimit ?? '500'), tenant.primaryCurrency),
            outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
            address: String(row.address ?? ''),
            createdAt: serverTimestamp(),
          });
          imported += 1;
        } else if (target === 'suppliers') {
          const id = makeId('sup');
          await createEntityDoc(tenant.id, 'suppliers', id, {
            id,
            tenantId: tenant.id,
            code: String(row[colMap.code] ?? '').trim(),
            name: String(row[colMap.name] ?? '').trim(),
            phone: String(row.phone ?? ''),
            email: String(row.email ?? ''),
            taxId: String(row.taxId ?? ''),
            outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
            address: String(row.address ?? ''),
            createdAt: serverTimestamp(),
          });
          imported += 1;
        } else if (target === 'opening_stock' && defaultWh && defaultBr) {
          const sku = String(row[colMap.sku] ?? '').trim();
          const qty = String(row[colMap.quantity] ?? '0').trim();
          const prod = products.find((p) => p.sku === sku);
          if (prod) {
            await recordInventoryMovementTransaction({
              tenantId: tenant.id,
              product: prod,
              warehouseId: defaultWh.id,
              branchId: defaultBr.id,
              movementType: 'opening_stock',
              quantity: qty,
              reason: String(row.reason ?? 'Excel opening stock import'),
              actorUid: member.uid,
              actorName: member.name,
              allowNegativeInventory: tenant.allowNegativeInventory,
            });
            imported += 1;
          }
        }
      }
      setReportText(`Successfully imported ${imported} ${target} records.`);
      setStep(9);
      onNotify('success', `Imported ${imported} records.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Import execution failed.');
    } finally {
      setImporting(false);
    }
  };

  const exportDataset = (dataset: string) => {
    let rows: Record<string, unknown>[] = [];
    if (dataset === 'products') {
      rows = products.map((p) => ({
        SKU: p.sku,
        Barcode: p.barcode ?? '',
        Name: p.name,
        Category: p.categoryName ?? '',
        Type: p.productType,
        Unit: p.unit,
        Cost: p.purchasePrice,
        Price: p.sellingPrice,
        TaxPct: p.taxRate,
        Status: p.status,
      }));
    } else if (dataset === 'inventory') {
      rows = balances.map((b) => ({
        ProductId: b.productId,
        WarehouseId: b.warehouseId,
        Quantity: b.quantity,
        Reserved: b.reservedQty,
      }));
    } else if (dataset === 'sales') {
      rows = sales.map((s) => ({
        Invoice: s.invoiceNumber,
        Status: s.status,
        Customer: s.customerName ?? 'Walk-in',
        Currency: s.currency,
        Subtotal: s.subtotal ?? '0',
        Tax: s.taxTotal ?? '0',
        GrandTotal: s.grandTotal,
      }));
    } else if (dataset === 'purchases') {
      rows = purchases.map((p) => ({
        PO: p.poNumber,
        Supplier: p.supplierName ?? '',
        Status: p.status,
        GrandTotal: p.grandTotal,
      }));
    } else if (dataset === 'employees') {
      rows = members.map((m) => ({
        Code: m.employeeCode ?? '',
        Name: m.name,
        Email: m.email,
        Role: m.role,
        Status: m.status,
      }));
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), dataset);
    XLSX.writeFile(wb, `roguebyte-${dataset}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('navImportExport')}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Guided Excel/CSV import pipeline with strict schema validation and full data exports.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Upload className="w-4 h-4 text-blue-600" />
              {t('importWizardTitle')} · Step {step}/9
            </h2>
            <a
              href={`/api/import/template/${target}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              {t('downloadTemplate')}
            </a>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['products', 'customers', 'suppliers', 'opening_stock'] as ImportTarget[]).map((tgt) => (
              <button
                key={tgt}
                type="button"
                onClick={() => {
                  setTarget(tgt);
                  setStep(1);
                  setRawRows([]);
                  setValidationErrors([]);
                  setReportText(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  target === tgt
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {tgt.replace('_', ' ')}
              </button>
            ))}
          </div>

          <label className="block border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:border-blue-500 transition-colors">
            <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400 mb-2" />
            <div className="text-xs font-semibold">Select .xlsx, .xls, or .csv file</div>
            <div className="text-[11px] text-slate-500 mt-1">
              Validated securely via backend spreadsheet parser
            </div>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
            />
          </label>

          {rawRows.length > 0 && (
            <div className="space-y-4 text-xs">
              <div className="font-semibold">
                Column Mapping ({rawRows.length} rows detected)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {requiredFields[target].map((req) => (
                  <div key={req}>
                    <label className="block font-mono text-[11px] text-slate-500 mb-1">
                      Required: {req}
                    </label>
                    <select
                      value={colMap[req] ?? ''}
                      onChange={(e) => setColMap((prev) => ({ ...prev, [req]: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      <option value="">-- Select Column --</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={validateRows}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold cursor-pointer"
                >
                  Validate Records
                </button>
                {step >= 6 && validationErrors.length === 0 && (
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void executeImport()}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                  >
                    {importing ? t('processing') : `Confirm & Import (${validCount})`}
                  </button>
                )}
              </div>

              {validationErrors.length > 0 && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 space-y-1 max-h-40 overflow-y-auto font-mono text-[11px]">
                  {validationErrors.map((e, i) => (
                    <div key={i}>{e}</div>
                  ))}
                </div>
              )}

              {reportText && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-semibold">
                  {reportText}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-bold">Full Excel (.xlsx) Exports</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Export normalized spreadsheets for accounting, audits, or offline analysis.
          </p>
          <div className="grid grid-cols-1 gap-2">
            {[
              ['products', `Products Catalog (${products.length})`],
              ['inventory', `Inventory Balances (${balances.length})`],
              ['sales', `Sales & Invoices (${sales.length})`],
              ['purchases', `Purchase Orders (${purchases.length})`],
              ['employees', `Employees Directory (${members.length})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => exportDataset(key)}
                className="flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs font-medium cursor-pointer"
              >
                <span>{label}</span>
                <Download className="w-4 h-4 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
