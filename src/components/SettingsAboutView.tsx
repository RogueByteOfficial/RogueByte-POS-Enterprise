import { Building2, ExternalLink, KeyRound, Plus, Save, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { auth } from '../lib/firebase.ts';
import type { TranslationKey } from '../lib/i18n.ts';
import { CURRENCIES } from '../lib/money.ts';
import { hasPermission } from '../lib/rbac.ts';
import { updateTenantSettings, updateUserPreferences } from '../services/posDatabase.ts';
import type { CurrencyCode, Tenant, TenantMember, UserProfile } from '../types/pos.ts';

interface SettingsAboutViewProps {
  t: (k: TranslationKey) => string;
  userProfile: UserProfile;
  tenant: Tenant;
  tenants: Tenant[];
  member: TenantMember;
  onSwitchTenant: (tenantId: string) => Promise<void>;
  onCreateTenant: (payload: {
    companyName: string;
    legalName: string;
    taxNumber: string;
    primaryCurrency: CurrencyCode;
    branchName: string;
    warehouseName: string;
    seedStarterCatalog: boolean;
  }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function SettingsAboutView({
  t,
  userProfile,
  tenant,
  tenants,
  member,
  onSwitchTenant,
  onCreateTenant,
  onNotify,
}: SettingsAboutViewProps) {
  const [companyName, setCompanyName] = useState(tenant.companyName);
  const [legalName, setLegalName] = useState(tenant.legalName ?? '');
  const [taxNumber, setTaxNumber] = useState(tenant.taxNumber ?? '');
  const [phone, setPhone] = useState(tenant.phone ?? '');
  const [address, setAddress] = useState(tenant.address ?? '');
  const [primaryCurrency, setPrimaryCurrency] = useState<CurrencyCode>(tenant.primaryCurrency);
  const [currencyPosition, setCurrencyPosition] = useState<'before' | 'after'>(
    tenant.currencyPosition ?? 'before'
  );
  const [thousandsSep, setThousandsSep] = useState(tenant.thousandsSeparator ?? ',');
  const [decimalSep, setDecimalSep] = useState(tenant.decimalSeparator ?? '.');
  const [allowNegativeInventory, setAllowNegativeInventory] = useState(tenant.allowNegativeInventory);
  const [defaultTaxRate, setDefaultTaxRate] = useState(tenant.defaultTaxRate ?? '5.00');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(Boolean(userProfile.twoFactorEnabled));

  // Commercial License Verification
  const [licenseKey, setLicenseKey] = useState(tenant.licenseKey ?? '');
  const [licenseInfo, setLicenseInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // New Company Modal
  const [showNewCompany, setShowNewCompany] = useState(false);
  const [newCompName, setNewCompName] = useState('');
  const [newCompCurrency, setNewCompCurrency] = useState<CurrencyCode>('OMR');

  const canManageSettings = hasPermission(member, 'settings.manage');

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setSaving(true);
    try {
      await updateTenantSettings(tenant.id, member.uid, member.email, {
        companyName: companyName.trim(),
        legalName: legalName.trim(),
        taxNumber: taxNumber.trim(),
        phone: phone.trim(),
        address: address.trim(),
        primaryCurrency,
        currencyPosition,
        thousandsSeparator: thousandsSep,
        decimalSeparator: decimalSep,
        allowNegativeInventory,
        defaultTaxRate,
      });
      await updateUserPreferences(userProfile.uid, { twoFactorEnabled });
      onNotify('success', 'Company and security settings updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyLicense = async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/license/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({ licenseKey }),
      });
      const data = (await resp.json()) as { valid?: boolean; plan?: string; message?: string; error?: string };
      if (!resp.ok || !data.valid) {
        setLicenseInfo(data.message ?? data.error ?? 'Invalid license key.');
        onNotify('error', data.message ?? 'License verification failed.');
        return;
      }
      setLicenseInfo(data.message ?? 'License verified.');
      if (canManageSettings) {
        await updateTenantSettings(tenant.id, member.uid, member.email, {
          licenseKey: licenseKey.trim(),
          licenseStatus: 'active',
          licensePlan: (data.plan as Tenant['licensePlan']) ?? 'enterprise',
        });
      }
      onNotify('success', data.message ?? 'Commercial license activated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'License verification error.');
    }
  };

  const handleGenerateEnterpriseKey = async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/license/issue-trial', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token ?? ''}`,
        },
        body: JSON.stringify({
          plan: 'enterprise',
          tenantCode: tenant.companyName.slice(0, 6) || 'CORP',
        }),
      });
      const data = (await resp.json()) as { licenseKey?: string; message?: string };
      if (data.licenseKey) {
        setLicenseKey(data.licenseKey);
        setLicenseInfo(data.message ?? 'Signed license key issued.');
      }
    } catch {
      onNotify('error', 'Failed to request signed license key.');
    }
  };

  const handleCreateNewTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompName.trim()) return;
    setSaving(true);
    try {
      await onCreateTenant({
        companyName: newCompName.trim(),
        legalName: newCompName.trim(),
        taxNumber: '',
        primaryCurrency: newCompCurrency,
        branchName: 'Main Branch',
        warehouseName: 'Main Warehouse',
        seedStarterCatalog: true,
      });
      setShowNewCompany(false);
      setNewCompName('');
      onNotify('success', 'New independent company tenant provisioned.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create company.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navSettings')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Multi-tenant administration, currency precision, commercial licensing, and product info.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewCompany(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          {t('newCompany')}
        </button>
      </div>

      {/* Multi-Tenant Company Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Building2 className="w-4 h-4 text-blue-600" />
          <span>{t('switchCompany')} ({tenants.length} isolated workspaces)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {tenants.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void onSwitchTenant(item.id)}
              className={`px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                item.id === tenant.id
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {item.companyName} · {item.primaryCurrency}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Company & Currency Settings */}
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
        >
          <h2 className="text-sm font-bold">Company Profile & Currency Precision</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">{t('companyName')}</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">{t('legalName')}</label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">{t('taxNumber')}</label>
              <input
                type="text"
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">{t('primaryCurrency')}</label>
              <select
                value={primaryCurrency}
                onChange={(e) => setPrimaryCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {Object.values(CURRENCIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({c.decimals} decimals)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Symbol Position</label>
              <select
                value={currencyPosition}
                onChange={(e) => setCurrencyPosition(e.target.value as 'before' | 'after')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="before">Before ($100.00)</option>
                <option value="after">After (100.000 OMR)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Thousands / Decimal Separator</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={1}
                  value={thousandsSep}
                  onChange={(e) => setThousandsSep(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-center"
                />
                <input
                  type="text"
                  maxLength={1}
                  value={decimalSep}
                  onChange={(e) => setDecimalSep(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-center"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Default Tax Rate (%)</label>
              <input
                type="number"
                step="0.01"
                value={defaultTaxRate}
                onChange={(e) => setDefaultTaxRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowNegativeInventory}
                onChange={(e) => setAllowNegativeInventory(e.target.checked)}
              />
              <span>{t('negativeInventoryPolicy')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={twoFactorEnabled}
                onChange={(e) => setTwoFactorEnabled(e.target.checked)}
              />
              <span>Enforce Two-Factor Authentication preference on account</span>
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving || !canManageSettings}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? t('processing') : t('save')}
            </button>
          </div>
        </form>

        {/* Server-Side License + About RogueByte POS */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600" />
                {t('licenseVerification')}
              </h2>
              <span className="font-mono uppercase text-[11px] text-emerald-700 dark:text-emerald-400">
                {tenant.licensePlan ?? 'enterprise'} · {tenant.licenseStatus}
              </span>
            </div>

            <input
              type="text"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value)}
              placeholder="RB-ENT-TAG-XXXXXXXX"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
            />
            {licenseInfo && (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                {licenseInfo}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleVerifyLicense()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {t('verifyLicense')}
              </button>
              <button
                type="button"
                onClick={() => void handleGenerateEnterpriseKey()}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium cursor-pointer"
              >
                Generate Signed Key
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <img
                src="/src/assets/images/roguebyte_emblem_1795792401845.jpg"
                alt="RogueByte POS"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
              <div>
                <h2 className="text-sm font-bold">RogueByte POS</h2>
                <p className="text-slate-500">Developed by {t('developerBrand')}</p>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <a
                href="https://roguebyte.online"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-blue-600 hover:underline"
              >
                <span>{t('officialWebsite')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href="https://github.com/RogueByteOfficial"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-blue-600 hover:underline"
              >
                <span>{t('githubRepo')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href="https://ko-fi.com/roguebyte"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-blue-600 hover:underline"
              >
                <span>{t('supportDonations')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href="/api/docs/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-slate-600 dark:text-slate-300 hover:underline"
              >
                <span>OpenAPI 3.0 Specification</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
              {t('copyrightNotice')}
            </p>
          </div>
        </div>
      </div>

      {/* New Company Tenant Modal */}
      {showNewCompany && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('newCompany')}</h3>
              <button type="button" onClick={() => setShowNewCompany(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateNewTenant(e)} className="space-y-3 text-xs">
              <input
                required
                type="text"
                value={newCompName}
                onChange={(e) => setNewCompName(e.target.value)}
                placeholder={t('companyName')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <select
                value={newCompCurrency}
                onChange={(e) => setNewCompCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {Object.values(CURRENCIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCompany(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                >
                  {t('createWorkspace')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
