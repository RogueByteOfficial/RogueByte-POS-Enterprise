import { Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { formatMoney } from '../lib/money.ts';
import type { PaperSize, Sale, Tenant } from '../types/pos.ts';

interface PrintableInvoiceProps {
  tenant: Tenant;
  sale: Sale;
  paperSizeOverride?: PaperSize;
  onClose: () => void;
}

export function PrintableInvoice({
  tenant,
  sale,
  paperSizeOverride,
  onClose,
}: PrintableInvoiceProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const paper = paperSizeOverride ?? tenant.invoicePaperSize ?? '80mm';
  const isThermal = paper === '58mm' || paper === '80mm';

  useEffect(() => {
    const payload = JSON.stringify({
      inv: sale.invoiceNumber,
      seller: tenant.companyName,
      taxId: tenant.taxNumber ?? '',
      total: sale.grandTotal,
      currency: sale.currency,
    });
    void QRCode.toDataURL(payload, { width: 120, margin: 1 }).then(setQrDataUrl).catch(() => {});
  }, [sale, tenant]);

  const widthClass =
    paper === '58mm'
      ? 'max-w-[260px]'
      : paper === '80mm'
        ? 'max-w-[340px]'
        : paper === 'A5'
          ? 'max-w-[560px]'
          : 'max-w-[780px]';

  const moneyFmt = (val?: string) =>
    formatMoney(val ?? '0', sale.currency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {sale.invoiceNumber} · {paper} Format
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tenant.companyName} · {sale.status.toUpperCase()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto bg-slate-100 dark:bg-slate-950 flex justify-center">
          <div
            id="roguebyte-printable-document"
            className={`${widthClass} w-full bg-white text-slate-900 border border-slate-200 p-6 font-sans text-xs`}
          >
            <div className={isThermal ? 'text-center space-y-1 pb-3 border-b border-dashed border-slate-300' : 'flex justify-between items-start pb-4 border-b border-slate-200'}>
              <div>
                {tenant.logoUrl && (
                  <img
                    src={tenant.logoUrl}
                    alt={tenant.companyName}
                    referrerPolicy="no-referrer"
                    className={`h-10 object-contain mb-2 ${isThermal ? 'mx-auto' : ''}`}
                  />
                )}
                <div className="text-base font-bold tracking-tight text-slate-900">
                  {tenant.receiptHeader || tenant.companyName}
                </div>
                {tenant.legalName && tenant.legalName !== tenant.companyName && (
                  <div className="text-slate-600">{tenant.legalName}</div>
                )}
                {tenant.address && <div className="text-slate-600">{tenant.address}</div>}
                {tenant.phone && <div className="text-slate-600">Tel: {tenant.phone}</div>}
                {tenant.taxNumber && <div className="font-mono text-slate-700">Tax ID: {tenant.taxNumber}</div>}
              </div>

              <div className={isThermal ? 'pt-2' : 'text-right'}>
                <div className="text-sm font-bold uppercase tracking-wide text-slate-900">
                  {tenant.invoiceTitle || 'TAX INVOICE'}
                </div>
                <div className="font-mono text-slate-700 mt-1">{sale.invoiceNumber}</div>
                <div className="text-slate-500 font-mono">
                  {new Date().toLocaleDateString()} · {new Date().toLocaleTimeString()}
                </div>
                <div className="text-slate-600 mt-1">Cashier: {sale.cashierName ?? 'Staff'}</div>
                <div className="text-slate-600">Customer: {sale.customerName ?? 'Walk-in'}</div>
              </div>
            </div>

            <div className="py-3 border-b border-dashed border-slate-300">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-1 font-semibold">Item</th>
                    <th className="py-1 text-right font-semibold">Qty</th>
                    {!isThermal && <th className="py-1 text-right font-semibold">Price</th>}
                    <th className="py-1 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sale.items.map((item, idx) => (
                    <tr key={`${item.productId}_${idx}`} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5 pr-2">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {item.sku} · {moneyFmt(item.unitPrice)}/{item.unit}
                          {Number(item.discountPct) > 0 ? ` · -${item.discountPct}%` : ''}
                        </div>
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums">{item.quantity}</td>
                      {!isThermal && (
                        <td className="py-1.5 text-right font-mono tabular-nums">{moneyFmt(item.unitPrice)}</td>
                      )}
                      <td className="py-1.5 text-right font-mono tabular-nums font-medium">{moneyFmt(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="py-3 space-y-1 border-b border-dashed border-slate-300 font-mono tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{moneyFmt(sale.subtotal)}</span>
              </div>
              {Number(sale.discountTotal ?? 0) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Discount</span>
                  <span>-{moneyFmt(sale.discountTotal)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Tax</span>
                <span>{moneyFmt(sale.taxTotal)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                <span>Total</span>
                <span>{moneyFmt(sale.grandTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-700 pt-1">
                <span>Paid ({sale.payments.map((p) => p.method).join(', ') || 'None'})</span>
                <span>{moneyFmt(sale.paidTotal)}</span>
              </div>
              {Number(sale.changeDue ?? 0) > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>Change</span>
                  <span>{moneyFmt(sale.changeDue)}</span>
                </div>
              )}
            </div>

            <div className="pt-4 text-center space-y-2">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Invoice verification QR code"
                  className="w-24 h-24 mx-auto border border-slate-200 p-1"
                />
              )}
              {tenant.receiptFooter && <div className="text-slate-700">{tenant.receiptFooter}</div>}
              {!isThermal && tenant.termsAndConditions && (
                <div className="text-[10px] text-slate-500 pt-2 border-t border-slate-100">
                  {tenant.termsAndConditions}
                </div>
              )}
              <div className="text-[10px] text-slate-400 pt-1">
                {tenant.invoiceFooter || 'RogueByte POS · Copyright © 2026 Roguebyte sido'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
