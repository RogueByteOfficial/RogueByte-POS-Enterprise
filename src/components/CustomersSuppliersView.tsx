import { serverTimestamp } from 'firebase/firestore';
import { Download, Plus, X } from 'lucide-react';
import { useState } from 'react';
import * as XLSX from 'xlsx';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, roundCurrency } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import { createEntityDoc, makeId, updateEntityDoc } from '../services/posDatabase.ts';
import type { Customer, Sale, Supplier, Tenant, TenantMember } from '../types/pos.ts';

interface CustomersSuppliersViewProps {
  t: (k: TranslationKey) => string;
  mode: 'customers' | 'suppliers';
  tenant: Tenant;
  member: TenantMember;
  customers: Customer[];
  suppliers: Supplier[];
  sales: Sale[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function CustomersSuppliersView({
  t,
  mode,
  tenant,
  member,
  customers,
  suppliers,
  sales,
  onNotify,
}: CustomersSuppliersViewProps) {
  const [showModal, setShowModal] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [groupOrTax, setGroupOrTax] = useState('');
  const [creditLimit, setCreditLimit] = useState('500');
  const [address, setAddress] = useState('');
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);

  const moneyFmt = (val: string) =>
    formatMoney(val, tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const perm = mode === 'customers' ? 'customers.manage' : 'suppliers.manage';
    if (!hasPermission(member, perm)) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setSaving(true);
    try {
      if (mode === 'customers') {
        const id = makeId('cust');
        await createEntityDoc(tenant.id, 'customers', id, {
          id,
          tenantId: tenant.id,
          code: code || `CUST-${customers.length + 1}`,
          name: name.trim(),
          phone,
          email,
          groupName: groupOrTax || 'Retail',
          loyaltyPoints: 0,
          creditLimit: roundCurrency(creditLimit, tenant.primaryCurrency),
          outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
          address,
          createdAt: serverTimestamp(),
        } satisfies Customer);
        onNotify('success', 'Customer created.');
      } else {
        const id = makeId('sup');
        await createEntityDoc(tenant.id, 'suppliers', id, {
          id,
          tenantId: tenant.id,
          code: code || `SUP-${suppliers.length + 1}`,
          name: name.trim(),
          phone,
          email,
          taxId: groupOrTax,
          outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
          address,
          createdAt: serverTimestamp(),
        } satisfies Supplier);
        onNotify('success', 'Supplier created.');
      }
      setShowModal(false);
      setCode('');
      setName('');
      setPhone('');
      setEmail('');
      setGroupOrTax('');
      setAddress('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const rows =
      mode === 'customers'
        ? customers.map((c) => ({
            Code: c.code,
            Name: c.name,
            Phone: c.phone ?? '',
            Email: c.email ?? '',
            Group: c.groupName ?? '',
            LoyaltyPoints: c.loyaltyPoints,
            CreditLimit: c.creditLimit,
            Balance: c.outstandingBalance,
          }))
        : suppliers.map((s) => ({
            Code: s.code,
            Name: s.name,
            Phone: s.phone ?? '',
            Email: s.email ?? '',
            TaxId: s.taxId ?? '',
            Balance: s.outstandingBalance,
          }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), mode);
    XLSX.writeFile(wb, `roguebyte-${mode}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {mode === 'customers' ? t('navCustomers') : t('navSuppliers')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'customers'
              ? `${customers.length} customer accounts · Loyalty & credit limits`
              : `${suppliers.length} supplier accounts · Payables & procurement`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportExcel')}
          </button>
          <button
            type="button"
            onClick={() => {
              setCode(mode === 'customers' ? `CUST-${customers.length + 101}` : `SUP-${suppliers.length + 101}`);
              setShowModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {mode === 'customers' ? t('addCustomer') : t('addSupplier')}
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
              <th className="py-3 px-4 text-left font-medium">Code</th>
              <th className="py-3 px-4 text-left font-medium">Name</th>
              <th className="py-3 px-4 text-left font-medium">Contact</th>
              <th className="py-3 px-4 text-left font-medium">
                {mode === 'customers' ? 'Group / Loyalty' : 'Tax ID'}
              </th>
              <th className="py-3 px-4 text-right font-medium">Outstanding</th>
              <th className="py-3 px-4 text-right font-medium">{t('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {mode === 'customers' ? (
              customers.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-3 px-4 font-mono">{c.code}</td>
                  <td className="py-3 px-4 font-semibold">{c.name}</td>
                  <td className="py-3 px-4 text-slate-500">
                    {c.phone || '—'} · {c.email || '—'}
                  </td>
                  <td className="py-3 px-4">
                    {c.groupName ?? 'Retail'} · <span className="font-mono">{c.loyaltyPoints} pts</span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {moneyFmt(c.outstandingBalance)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setStatementCustomer(c)}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      Statement
                    </button>
                    {Number(c.outstandingBalance) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateEntityDoc(tenant.id, 'customers', c.id, {
                            outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
                          })
                        }
                        className="px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                      >
                        Settle Balance
                      </button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              suppliers.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-3 px-4 font-mono">{s.code}</td>
                  <td className="py-3 px-4 font-semibold">{s.name}</td>
                  <td className="py-3 px-4 text-slate-500">
                    {s.phone || '—'} · {s.email || '—'}
                  </td>
                  <td className="py-3 px-4 font-mono">{s.taxId || '—'}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {moneyFmt(s.outstandingBalance)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {Number(s.outstandingBalance) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateEntityDoc(tenant.id, 'suppliers', s.id, {
                            outstandingBalance: roundCurrency(0, tenant.primaryCurrency),
                          })
                        }
                        className="px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                      >
                        Record Payment
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {mode === 'customers' ? t('addCustomer') : t('addSupplier')}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
              <input
                required
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full Name / Business Name"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <input
                type="text"
                value={groupOrTax}
                onChange={(e) => setGroupOrTax(e.target.value)}
                placeholder={mode === 'customers' ? 'Customer Group (Retail / VIP / Wholesale)' : 'Tax ID'}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              {mode === 'customers' && (
                <input
                  type="number"
                  step="0.01"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="Credit Limit"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              )}
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Address"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                >
                  {t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {statementCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Customer Statement · {statementCustomer.name}
              </h3>
              <button type="button" onClick={() => setStatementCustomer(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs font-mono flex justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span>Points: {statementCustomer.loyaltyPoints}</span>
              <span>Credit Limit: {moneyFmt(statementCustomer.creditLimit)}</span>
              <span>Outstanding: {moneyFmt(statementCustomer.outstandingBalance)}</span>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {sales
                .filter((s) => s.customerId === statementCustomer.id)
                .map((s) => (
                  <div key={s.id} className="py-2 flex justify-between font-mono">
                    <span>
                      {s.invoiceNumber} · {s.status}
                    </span>
                    <span>{moneyFmt(s.grandTotal)}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
