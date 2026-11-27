import { Printer, Save } from 'lucide-react';
import { useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import { roundCurrency } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import { updateTenantSettings } from '../services/posDatabase.ts';
import type { PaperSize, Sale, Tenant, TenantMember } from '../types/pos.ts';
import { PrintableInvoice } from './PrintableInvoice.tsx';

interface InvoiceDesignerViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function InvoiceDesignerView({ t, tenant, member, onNotify }: InvoiceDesignerViewProps) {
  const [invoiceTitle, setInvoiceTitle] = useState(tenant.invoiceTitle ?? 'TAX INVOICE');
  const [invoicePrefix, setInvoicePrefix] = useState(tenant.invoicePrefix ?? 'INV-');
  const [invoicePaperSize, setInvoicePaperSize] = useState<PaperSize>(tenant.invoicePaperSize ?? '80mm');
  const [receiptHeader, setReceiptHeader] = useState(tenant.receiptHeader ?? tenant.companyName);
  const [receiptFooter, setReceiptFooter] = useState(tenant.receiptFooter ?? '');
  const [invoiceFooter, setInvoiceFooter] = useState(tenant.invoiceFooter ?? '');
  const [termsAndConditions, setTermsAndConditions] = useState(tenant.termsAndConditions ?? '');
  const [dateFormat, setDateFormat] = useState(tenant.dateFormat ?? 'YYYY-MM-DD');
  const [logoUrl, setLogoUrl] = useState(tenant.logoUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [showSamplePrint, setShowSamplePrint] = useState(false);

  const canDesign = hasPermission(member, 'invoices.design');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDesign) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setSaving(true);
    try {
      await updateTenantSettings(tenant.id, member.uid, member.email, {
        invoiceTitle,
        invoicePrefix,
        invoicePaperSize,
        receiptHeader,
        receiptFooter,
        invoiceFooter,
        termsAndConditions,
        dateFormat,
        logoUrl,
      });
      onNotify('success', 'Invoice & receipt template saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save template.');
    } finally {
      setSaving(false);
    }
  };

  const sampleSale: Sale = {
    id: 'preview_01',
    tenantId: tenant.id,
    invoiceNumber: `${invoicePrefix}01042`,
    branchId: 'br_1',
    warehouseId: 'wh_1',
    cashierUid: member.uid,
    cashierName: member.name,
    customerName: 'Sample Retail Customer',
    status: 'completed',
    currency: tenant.primaryCurrency,
    subtotal: roundCurrency(40, tenant.primaryCurrency),
    discountTotal: roundCurrency(0, tenant.primaryCurrency),
    taxTotal: roundCurrency(2, tenant.primaryCurrency),
    grandTotal: roundCurrency(42, tenant.primaryCurrency),
    paidTotal: roundCurrency(50, tenant.primaryCurrency),
    changeDue: roundCurrency(8, tenant.primaryCurrency),
    items: [
      {
        productId: 'p1',
        sku: 'RB-BEV-101',
        name: 'Single-Origin Espresso Roast 250g',
        unit: 'bag',
        quantity: '2',
        unitPrice: roundCurrency(20, tenant.primaryCurrency),
        purchasePrice: roundCurrency(10, tenant.primaryCurrency),
        discountPct: '0',
        taxRate: '5.00',
        lineSubtotal: roundCurrency(40, tenant.primaryCurrency),
        lineDiscount: roundCurrency(0, tenant.primaryCurrency),
        lineTax: roundCurrency(2, tenant.primaryCurrency),
        lineTotal: roundCurrency(42, tenant.primaryCurrency),
      },
    ],
    payments: [{ method: 'cash', amount: roundCurrency(50, tenant.primaryCurrency) }],
  };

  const previewTenant: Tenant = {
    ...tenant,
    invoiceTitle,
    invoicePrefix,
    invoicePaperSize,
    receiptHeader,
    receiptFooter,
    invoiceFooter,
    termsAndConditions,
    dateFormat,
    logoUrl,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navInvoices')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Customize A4, A5, 80mm, and 58mm thermal invoices with live QR verification.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSamplePrint(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Print Sample ({invoicePaperSize})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Invoice Title</label>
              <input
                type="text"
                value={invoiceTitle}
                onChange={(e) => setInvoiceTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Invoice Number Prefix</label>
              <input
                type="text"
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Paper Size</label>
              <select
                value={invoicePaperSize}
                onChange={(e) => setInvoicePaperSize(e.target.value as PaperSize)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="80mm">80mm Thermal Receipt</option>
                <option value="58mm">58mm Compact Thermal</option>
                <option value="A4">A4 Full Invoice</option>
                <option value="A5">A5 Half-Page Invoice</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Date Format</label>
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              >
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Company Logo URL (Optional)</label>
            <input
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Receipt Header</label>
            <input
              type="text"
              value={receiptHeader}
              onChange={(e) => setReceiptHeader(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Receipt Footer</label>
            <input
              type="text"
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Invoice Footer</label>
            <input
              type="text"
              value={invoiceFooter}
              onChange={(e) => setInvoiceFooter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Terms & Conditions</label>
            <textarea
              rows={3}
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving || !canDesign}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? t('processing') : t('save')}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col items-center">
          <div className="w-full max-w-[320px] bg-white text-slate-900 border border-slate-200 p-5 text-xs space-y-3">
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="text-sm font-bold">{receiptHeader || tenant.companyName}</div>
              {tenant.taxNumber && <div className="font-mono text-[11px] text-slate-600">Tax ID: {tenant.taxNumber}</div>}
              <div className="font-bold mt-2 uppercase">{invoiceTitle}</div>
              <div className="font-mono text-[11px] text-slate-500">{sampleSale.invoiceNumber}</div>
            </div>
            <div className="flex justify-between font-mono text-[11px]">
              <span>2x Espresso Roast</span>
              <span>{sampleSale.grandTotal} {tenant.primaryCurrency}</span>
            </div>
            <div className="border-t border-dashed border-slate-300 pt-3 text-center space-y-1 text-[11px] text-slate-600">
              <div>{receiptFooter}</div>
              <div className="text-[10px] text-slate-400">{invoiceFooter}</div>
            </div>
          </div>
        </div>
      </div>

      {showSamplePrint && (
        <PrintableInvoice
          tenant={previewTenant}
          sale={sampleSale}
          paperSizeOverride={invoicePaperSize}
          onClose={() => setShowSamplePrint(false)}
        />
      )}
    </div>
  );
}
