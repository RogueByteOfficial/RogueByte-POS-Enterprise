import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  DatabaseBackup,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Printer,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SignInScreen, WorkspaceOnboarding } from './components/AuthAndOnboarding.tsx';
import { BackupsAuditView } from './components/BackupsAuditView.tsx';
import { BranchesEmployeesView } from './components/BranchesEmployeesView.tsx';
import { CustomersSuppliersView } from './components/CustomersSuppliersView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ImportExportView } from './components/ImportExportView.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { InvoiceDesignerView } from './components/InvoiceDesignerView.tsx';
import { PosTerminalView } from './components/PosTerminalView.tsx';
import { ProductsView } from './components/ProductsView.tsx';
import { PurchasingExpensesView } from './components/PurchasingExpensesView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SettingsAboutView } from './components/SettingsAboutView.tsx';
import { ToastContainer, type ToastMessage } from './components/Toast.tsx';
import { auth, db, googleAuthProvider } from './lib/firebase.ts';
import { LANGUAGE_META, translate, type TranslationKey } from './lib/i18n.ts';
import { ROLE_DEFINITIONS, hasPermission } from './lib/rbac.ts';
import {
  createTenantWorkspace,
  ensureUserProfile,
  getUserTenants,
  makeId,
  subscribeTenantCollection,
  subscribeTenantDoc,
  updateUserPreferences,
} from './services/posDatabase.ts';
import type {
  AuditLog,
  BackupRecord,
  Branch,
  Category,
  CurrencyCode,
  Customer,
  Expense,
  InventoryBalance,
  InventoryMovement,
  LanguageCode,
  PriceHistory,
  Product,
  PurchaseOrder,
  Register,
  RegisterSession,
  Sale,
  Supplier,
  Tenant,
  TenantMember,
  ThemeMode,
  UserProfile,
  Warehouse,
} from './types/pos.ts';

type NavTab =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'inventory'
  | 'purchasing'
  | 'expenses'
  | 'customers'
  | 'suppliers'
  | 'branches'
  | 'reports'
  | 'invoices'
  | 'import_export'
  | 'backups'
  | 'settings';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [tenantDoc, setTenantDoc] = useState<Tenant | null>(null);
  const [memberDoc, setMemberDoc] = useState<TenantMember | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);

  const [lang, setLang] = useState<LanguageCode>('en');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Real-time tenant collections
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [registerSessions, setRegisterSessions] = useState<RegisterSession[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistory[]>([]);
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [purchases, setPurchases] = useState<PurchaseOrder[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [members, setMembers] = useState<TenantMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);

  const t = useCallback((key: TranslationKey) => translate(lang, key), [lang]);

  const notify = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4800);
  }, []);

  // Synchronize document direction (LTR/RTL) and color theme class
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = LANGUAGE_META[lang].dir;
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const loadUserWorkspace = useCallback(async (user: User) => {
    setWorkspaceLoading(true);
    try {
      const profile = await ensureUserProfile({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Operator',
      });
      setUserProfile(profile);
      if (profile.preferredLanguage) setLang(profile.preferredLanguage);
      if (profile.preferredTheme) setTheme(profile.preferredTheme);

      const list = await getUserTenants(profile);
      setTenants(list);

      const preferred =
        profile.activeTenantId && list.some((item) => item.id === profile.activeTenantId)
          ? profile.activeTenantId
          : list[0]?.id ?? null;

      setActiveTenantId(preferred);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to initialize user workspace.');
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void loadUserWorkspace(user);
      } else {
        setUserProfile(null);
        setTenants([]);
        setActiveTenantId(null);
        setTenantDoc(null);
        setMemberDoc(null);
      }
    });
    return unsub;
  }, [loadUserWorkspace]);

  // Load current member doc whenever activeTenantId or user changes
  useEffect(() => {
    if (!activeTenantId || !firebaseUser) {
      setMemberDoc(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const memSnap = await getDoc(doc(db, 'tenants', activeTenantId, 'members', firebaseUser.uid));
        if (cancelled) return;
        if (memSnap.exists()) {
          setMemberDoc(memSnap.data() as TenantMember);
        } else {
          // Check if user is tenant owner
          const tSnap = await getDoc(doc(db, 'tenants', activeTenantId));
          if (cancelled) return;
          if (tSnap.exists() && (tSnap.data() as Tenant).ownerUid === firebaseUser.uid) {
            setMemberDoc({
              uid: firebaseUser.uid,
              tenantId: activeTenantId,
              name: firebaseUser.displayName || firebaseUser.email || 'Owner',
              email: firebaseUser.email || '',
              role: 'company_owner',
              permissions: [...ROLE_DEFINITIONS.company_owner.defaultPermissions],
              branchIds: [],
              status: 'active',
            });
          } else {
            setMemberDoc(null);
          }
        }
      } catch {
        if (!cancelled) setMemberDoc(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTenantId, firebaseUser]);

  // Real-time Firestore subscriptions for active tenant
  useEffect(() => {
    if (!activeTenantId || !memberDoc) return;

    const unsubs: Array<() => void> = [
      subscribeTenantDoc(activeTenantId, (docVal) => {
        setTenantDoc(docVal);
        if (docVal) {
          setTenants((prev) =>
            prev.some((item) => item.id === docVal.id)
              ? prev.map((item) => (item.id === docVal.id ? docVal : item))
              : [...prev, docVal]
          );
        }
      }),
      subscribeTenantCollection<Branch>(activeTenantId, 'branches', setBranches),
      subscribeTenantCollection<Warehouse>(activeTenantId, 'warehouses', setWarehouses),
      subscribeTenantCollection<Register>(activeTenantId, 'registers', setRegisters),
      subscribeTenantCollection<RegisterSession>(activeTenantId, 'registerSessions', setRegisterSessions, 'openedAt'),
      subscribeTenantCollection<Category>(activeTenantId, 'categories', setCategories),
      subscribeTenantCollection<Product>(activeTenantId, 'products', setProducts, 'updatedAt'),
      subscribeTenantCollection<PriceHistory>(activeTenantId, 'priceHistory', setPriceHistory, 'createdAt'),
      subscribeTenantCollection<InventoryBalance>(activeTenantId, 'inventoryBalances', setBalances),
      subscribeTenantCollection<InventoryMovement>(activeTenantId, 'inventoryMovements', setMovements, 'createdAt'),
      subscribeTenantCollection<Customer>(activeTenantId, 'customers', setCustomers),
      subscribeTenantCollection<Supplier>(activeTenantId, 'suppliers', setSuppliers),
      subscribeTenantCollection<Sale>(activeTenantId, 'sales', setSales, 'createdAt'),
      subscribeTenantCollection<PurchaseOrder>(activeTenantId, 'purchases', setPurchases, 'createdAt'),
      subscribeTenantCollection<Expense>(activeTenantId, 'expenses', setExpenses, 'createdAt'),
      subscribeTenantCollection<TenantMember>(activeTenantId, 'members', setMembers),
    ];

    if (hasPermission(memberDoc, 'audit.view')) {
      unsubs.push(subscribeTenantCollection<AuditLog>(activeTenantId, 'auditLogs', setAuditLogs, 'createdAt'));
    } else {
      setAuditLogs([]);
    }

    if (hasPermission(memberDoc, 'backups.manage')) {
      unsubs.push(subscribeTenantCollection<BackupRecord>(activeTenantId, 'backups', setBackups, 'createdAt'));
    } else {
      setBackups([]);
    }

    return () => {
      for (const fn of unsubs) fn();
    };
  }, [activeTenantId, memberDoc]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleChangeLang = (nextLang: LanguageCode) => {
    setLang(nextLang);
    if (firebaseUser) {
      void updateUserPreferences(firebaseUser.uid, { preferredLanguage: nextLang });
    }
  };

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (firebaseUser) {
      void updateUserPreferences(firebaseUser.uid, { preferredTheme: nextTheme });
    }
  };

  const handleCreateTenant = async (payload: {
    companyName: string;
    legalName: string;
    taxNumber: string;
    primaryCurrency: CurrencyCode;
    branchName: string;
    warehouseName: string;
    seedStarterCatalog: boolean;
  }) => {
    if (!firebaseUser) return;
    const { tenantId } = await createTenantWorkspace({
      ownerUid: firebaseUser.uid,
      ownerEmail: firebaseUser.email || '',
      ownerName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Owner',
      ...payload,
    });
    await loadUserWorkspace(firebaseUser);
    setActiveTenantId(tenantId);
    setActiveTab('pos');
    notify('success', `Workspace "${payload.companyName}" launched.`);
  };

  const handleSwitchTenant = async (tenantId: string) => {
    setActiveTenantId(tenantId);
    if (firebaseUser) {
      await updateUserPreferences(firebaseUser.uid, { activeTenantId: tenantId });
    }
    notify('info', 'Switched active company workspace.');
  };

  const navItems = useMemo(
    () =>
      [
        { id: 'dashboard', label: t('navDashboard'), icon: LayoutDashboard, visible: true },
        { id: 'pos', label: t('navPos'), icon: ShoppingCart, visible: hasPermission(memberDoc, 'pos.operate') },
        { id: 'products', label: t('navProducts'), icon: Package, visible: hasPermission(memberDoc, 'products.view') },
        { id: 'inventory', label: t('navInventory'), icon: Boxes, visible: hasPermission(memberDoc, 'inventory.view') },
        { id: 'purchasing', label: t('navPurchasing'), icon: Truck, visible: hasPermission(memberDoc, 'purchasing.view') },
        { id: 'expenses', label: t('navExpenses'), icon: Receipt, visible: hasPermission(memberDoc, 'expenses.view') },
        { id: 'customers', label: t('navCustomers'), icon: Users, visible: hasPermission(memberDoc, 'customers.view') },
        { id: 'suppliers', label: t('navSuppliers'), icon: ClipboardList, visible: hasPermission(memberDoc, 'suppliers.view') },
        {
          id: 'branches',
          label: t('navBranches'),
          icon: Building2,
          visible: hasPermission(memberDoc, 'branches.view') || hasPermission(memberDoc, 'employees.view'),
        },
        { id: 'reports', label: t('navReports'), icon: BarChart3, visible: hasPermission(memberDoc, 'reports.view') },
        { id: 'invoices', label: t('navInvoices'), icon: Printer, visible: hasPermission(memberDoc, 'invoices.design') },
        { id: 'import_export', label: t('navImportExport'), icon: FileSpreadsheet, visible: hasPermission(memberDoc, 'import_export.run') },
        {
          id: 'backups',
          label: t('navBackups'),
          icon: DatabaseBackup,
          visible: hasPermission(memberDoc, 'backups.manage') || hasPermission(memberDoc, 'audit.view'),
        },
        { id: 'settings', label: t('navSettings'), icon: Settings, visible: true },
      ].filter((item) => item.visible) as Array<{
        id: NavTab;
        label: string;
        icon: typeof LayoutDashboard;
        visible: boolean;
      }>,
    [t, memberDoc]
  );

  if (!authReady || (firebaseUser && workspaceLoading)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <img
            src="/src/assets/images/roguebyte_emblem_1795792401845.jpg"
            alt="RogueByte POS"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover mx-auto border border-slate-200 dark:border-slate-700"
          />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{t('loadingData')}</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <SignInScreen
        t={t}
        lang={lang}
        onChangeLang={handleChangeLang}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onSignIn={handleSignIn}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  if (!activeTenantId || tenants.length === 0) {
    return (
      <WorkspaceOnboarding
        t={t}
        userEmail={firebaseUser.email || ''}
        userName={firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Owner'}
        onCreate={handleCreateTenant}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!tenantDoc || !memberDoc || !userProfile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{t('loadingData')}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar Desktop + Mobile Drawer */}
      <aside
        className={`fixed inset-y-0 start-0 z-40 w-64 bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full lg:rtl:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/src/assets/images/roguebyte_emblem_1795792401845.jpg"
              alt="RogueByte POS"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-sm font-bold truncate">RogueByte POS</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {tenantDoc.companyName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="px-2 py-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {memberDoc.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {ROLE_DEFINITIONS[memberDoc.role]?.label ?? memberDoc.role}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('signOut')}</span>
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Three-Zone Header Bar */}
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-display text-base lg:text-lg font-bold truncate">
              {navItems.find((item) => item.id === activeTab)?.label ?? 'RogueByte POS'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {tenants.length > 1 && (
              <select
                value={tenantDoc.id}
                onChange={(e) => void handleSwitchTenant(e.target.value)}
                className="hidden sm:block px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                aria-label={t('switchCompany')}
              >
                {tenants.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.companyName} ({item.primaryCurrency})
                  </option>
                ))}
              </select>
            )}

            <span className="hidden md:inline-block px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300">
              {tenantDoc.primaryCurrency}
            </span>

            <div className="flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['en', 'ar', 'th'] as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => handleChangeLang(code)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === code
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              t={t}
              tenant={tenantDoc}
              branches={branches}
              products={products}
              balances={balances}
              sales={sales}
              expenses={expenses}
              registers={registers}
              onNavigatePos={() => setActiveTab('pos')}
            />
          )}

          {activeTab === 'pos' && (
            <PosTerminalView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              registers={registers}
              registerSessions={registerSessions}
              categories={categories}
              products={products}
              balances={balances}
              customers={customers}
              sales={sales}
              onNotify={notify}
            />
          )}

          {activeTab === 'products' && (
            <ProductsView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              categories={categories}
              suppliers={suppliers}
              products={products}
              balances={balances}
              priceHistory={priceHistory}
              onNotify={notify}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              products={products}
              balances={balances}
              movements={movements}
              onNotify={notify}
            />
          )}

          {(activeTab === 'purchasing' || activeTab === 'expenses') && (
            <PurchasingExpensesView
              t={t}
              mode={activeTab}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              suppliers={suppliers}
              products={products}
              purchases={purchases}
              expenses={expenses}
              onNotify={notify}
            />
          )}

          {(activeTab === 'customers' || activeTab === 'suppliers') && (
            <CustomersSuppliersView
              t={t}
              mode={activeTab}
              tenant={tenantDoc}
              member={memberDoc}
              customers={customers}
              suppliers={suppliers}
              sales={sales}
              onNotify={notify}
            />
          )}

          {activeTab === 'branches' && (
            <BranchesEmployeesView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              registers={registers}
              members={members}
              onNotify={notify}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              products={products}
              balances={balances}
              sales={sales}
              purchases={purchases}
              expenses={expenses}
              registerSessions={registerSessions}
            />
          )}

          {activeTab === 'invoices' && (
            <InvoiceDesignerView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              onNotify={notify}
            />
          )}

          {activeTab === 'import_export' && (
            <ImportExportView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              branches={branches}
              warehouses={warehouses}
              products={products}
              balances={balances}
              customers={customers}
              suppliers={suppliers}
              sales={sales}
              purchases={purchases}
              members={members}
              onNotify={notify}
            />
          )}

          {activeTab === 'backups' && (
            <BackupsAuditView
              t={t}
              tenant={tenantDoc}
              member={memberDoc}
              backups={backups}
              auditLogs={auditLogs}
              onNotify={notify}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsAboutView
              t={t}
              userProfile={userProfile}
              tenant={tenantDoc}
              tenants={tenants}
              member={memberDoc}
              onSwitchTenant={handleSwitchTenant}
              onCreateTenant={handleCreateTenant}
              onNotify={notify}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>{t('copyrightNotice')}</span>
          <div className="flex items-center gap-4">
            <a
              href="https://roguebyte.online"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              roguebyte.online
            </a>
            <a
              href="https://github.com/RogueByteOfficial"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              GitHub
            </a>
            <a
              href="https://ko-fi.com/roguebyte"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              ko-fi.com/roguebyte
            </a>
          </div>
        </footer>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
    </div>
  );
}
