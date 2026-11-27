import { Building2, Globe, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { CURRENCIES } from '../lib/money.ts';
import type { TranslationKey } from '../lib/i18n.ts';
import type { CurrencyCode, LanguageCode, ThemeMode } from '../types/pos.ts';

interface SignInScreenProps {
  t: (k: TranslationKey) => string;
  lang: LanguageCode;
  onChangeLang: (l: LanguageCode) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string | null;
}

export function SignInScreen({
  t,
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  onSignIn,
  signingIn,
  authError,
}: SignInScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src="/src/assets/images/roguebyte_emblem_1795792401845.jpg"
              alt="RogueByte POS"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
            />
            <span className="font-display text-lg font-bold tracking-tight">RogueByte POS</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['en', 'ar', 'th'] as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeLang(code)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === code
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
                Roguebyte sido · Commercial Retail Suite
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mb-3 text-balance">
                {t('signInTitle')}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-8">
                {t('signInSubtitle')}
              </p>

              <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 mb-8 border-t border-slate-200 dark:border-slate-800 pt-6">
                <div className="flex justify-between">
                  <span>Multi-Tenant Isolation</span>
                  <span className="font-mono text-xs text-slate-500">OMR · DZD · USD · THB</span>
                </div>
                <div className="flex justify-between">
                  <span>Ledger & Transactions</span>
                  <span className="font-mono text-xs text-slate-500">Atomic Stock Sync</span>
                </div>
                <div className="flex justify-between">
                  <span>Localization</span>
                  <span className="font-mono text-xs text-slate-500">EN · AR (RTL) · TH</span>
                </div>
              </div>
            </div>

            <div>
              {authError && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}

              <button
                type="button"
                disabled={signingIn}
                onClick={() => void onSignIn()}
                className="w-full py-3 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <Globe className="w-4 h-4" />
                {signingIn ? t('processing') : t('signInWithGoogle')}
              </button>

              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                {t('copyrightNotice')}
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 relative min-h-[340px]">
            <img
              src="/src/assets/images/retail_terminal_desk_1795792402572.jpg"
              alt="RogueByte POS commercial checkout terminal"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 p-6 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent text-white">
              <p className="text-sm font-semibold">
                Built for supermarkets, pharmacies, cafés, electronics, and multi-branch warehouses.
              </p>
              <p className="text-xs text-slate-200 mt-1">
                Exact decimal accounting · 58mm/80mm thermal & A4/A5 invoices · Role-based permissions
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

interface WorkspaceOnboardingProps {
  t: (k: TranslationKey) => string;
  userEmail: string;
  userName: string;
  onCreate: (payload: {
    companyName: string;
    legalName: string;
    taxNumber: string;
    primaryCurrency: CurrencyCode;
    branchName: string;
    warehouseName: string;
    seedStarterCatalog: boolean;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function WorkspaceOnboarding({
  t,
  userEmail,
  userName,
  onCreate,
  onSignOut,
}: WorkspaceOnboardingProps) {
  const [companyName, setCompanyName] = useState('Apex Retail Group');
  const [legalName, setLegalName] = useState('Apex Commercial Trading LLC');
  const [taxNumber, setTaxNumber] = useState('VAT-2026-88410');
  const [primaryCurrency, setPrimaryCurrency] = useState<CurrencyCode>('USD');
  const [branchName, setBranchName] = useState('Flagship Storefront');
  const [warehouseName, setWarehouseName] = useState('Central Distribution Warehouse');
  const [seedStarterCatalog, setSeedStarterCatalog] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) {
      setError('Company name is required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        companyName,
        legalName,
        taxNumber,
        primaryCurrency,
        branchName,
        warehouseName,
        seedStarterCatalog,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-2xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
        <div className="flex items-start justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold">{t('onboardingTitle')}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {userName} · {userEmail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            {t('signOut')}
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-400 mt-5 mb-6">
          {t('onboardingSubtitle')}
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('companyName')}
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('legalName')}
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('taxNumber')}
              </label>
              <input
                type="text"
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('primaryCurrency')}
              </label>
              <select
                value={primaryCurrency}
                onChange={(e) => setPrimaryCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {Object.values(CURRENCIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({c.decimals} decimals)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('branchName')}
              </label>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t('warehouseName')}
              </label>
              <input
                type="text"
                required
                value={warehouseName}
                onChange={(e) => setWarehouseName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={seedStarterCatalog}
              onChange={(e) => setSeedStarterCatalog(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>{t('seedStarterCatalog')}</span>
          </label>

          <div className="pt-4 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {submitting ? t('creatingWorkspace') : t('createWorkspace')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
