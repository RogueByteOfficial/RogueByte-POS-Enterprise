import { serverTimestamp } from 'firebase/firestore';
import { Plus, Shield, X } from 'lucide-react';
import { useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import { formatMoney, roundCurrency } from '../lib/money.ts';
import { ALL_PERMISSIONS, ROLE_DEFINITIONS, hasPermission } from '../lib/rbac.ts';
import {
  addMemberToTenant,
  createEntityDoc,
  makeId,
  updateMemberRole,
} from '../services/posDatabase.ts';
import type {
  Branch,
  PermissionCode,
  Register,
  RoleCode,
  Tenant,
  TenantMember,
  Warehouse,
} from '../types/pos.ts';

interface BranchesEmployeesViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  warehouses: Warehouse[];
  registers: Register[];
  members: TenantMember[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function BranchesEmployeesView({
  t,
  tenant,
  member,
  branches,
  warehouses,
  registers,
  members,
  onNotify,
}: BranchesEmployeesViewProps) {
  const [tab, setTab] = useState<'branches' | 'employees'>('branches');

  // Branch/Warehouse/Register modals
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [brName, setBrName] = useState('');
  const [brCode, setBrCode] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brPhone, setBrPhone] = useState('');

  const [showWhModal, setShowWhModal] = useState(false);
  const [whName, setWhName] = useState('');
  const [whCode, setWhCode] = useState('');
  const [whBranchId, setWhBranchId] = useState(branches[0]?.id ?? '');

  const [showRegModal, setShowRegModal] = useState(false);
  const [regName, setRegName] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regBranchId, setRegBranchId] = useState(branches[0]?.id ?? '');
  const [regWhId, setRegWhId] = useState(warehouses[0]?.id ?? '');

  // Employee RBAC Modal
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingMember, setEditingMember] = useState<TenantMember | null>(null);
  const [empUid, setEmpUid] = useState('');
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empTitle, setEmpTitle] = useState('Store Cashier');
  const [empRole, setEmpRole] = useState<RoleCode>('cashier');
  const [empPerms, setEmpPerms] = useState<PermissionCode[]>(ROLE_DEFINITIONS.cashier.defaultPermissions);
  const [empBranches, setEmpBranches] = useState<string[]>(branches[0] ? [branches[0].id] : []);
  const [empSalary, setEmpSalary] = useState('0');
  const [saving, setSaving] = useState(false);

  const canViewSalary = hasPermission(member, 'employees.view_salary');

  const moneyFmt = (val?: string) =>
    formatMoney(val ?? '0', tenant.primaryCurrency, {
      position: tenant.currencyPosition,
      thousandsSeparator: tenant.thousandsSeparator,
      decimalSeparator: tenant.decimalSeparator,
    });

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'branches.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    const id = makeId('br');
    setSaving(true);
    try {
      await createEntityDoc(tenant.id, 'branches', id, {
        id,
        tenantId: tenant.id,
        name: brName.trim(),
        code: brCode.trim() || `BR-${branches.length + 1}`,
        address: brAddress,
        phone: brPhone,
        email: tenant.email ?? '',
        managerName: member.name,
        status: 'active',
        createdAt: serverTimestamp(),
      } satisfies Branch);
      setShowBranchModal(false);
      setBrName('');
      setBrCode('');
      onNotify('success', 'Branch added.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create branch.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'branches.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    const id = makeId('wh');
    setSaving(true);
    try {
      await createEntityDoc(tenant.id, 'warehouses', id, {
        id,
        tenantId: tenant.id,
        branchId: whBranchId,
        name: whName.trim(),
        code: whCode.trim() || `WH-${warehouses.length + 1}`,
        isDefault: false,
        status: 'active',
        createdAt: serverTimestamp(),
      } satisfies Warehouse);
      setShowWhModal(false);
      setWhName('');
      setWhCode('');
      onNotify('success', 'Warehouse added.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create warehouse.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'branches.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    const id = makeId('reg');
    setSaving(true);
    try {
      await createEntityDoc(tenant.id, 'registers', id, {
        id,
        tenantId: tenant.id,
        branchId: regBranchId,
        warehouseId: regWhId,
        name: regName.trim(),
        code: regCode.trim() || `POS-${registers.length + 1}`,
        status: 'closed',
        createdAt: serverTimestamp(),
      } satisfies Register);
      setShowRegModal(false);
      setRegName('');
      setRegCode('');
      onNotify('success', 'Cash register added.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to add register.');
    } finally {
      setSaving(false);
    }
  };

  const openEmpCreate = () => {
    setEditingMember(null);
    setEmpUid(makeId('emp'));
    setEmpName('');
    setEmpEmail('');
    setEmpTitle('Cashier');
    setEmpRole('cashier');
    setEmpPerms([...ROLE_DEFINITIONS.cashier.defaultPermissions]);
    setEmpBranches(branches[0] ? [branches[0].id] : []);
    setEmpSalary('0');
    setShowEmpModal(true);
  };

  const openEmpEdit = (m: TenantMember) => {
    setEditingMember(m);
    setEmpUid(m.uid);
    setEmpName(m.name);
    setEmpEmail(m.email);
    setEmpTitle(m.jobTitle ?? '');
    setEmpRole(m.role);
    setEmpPerms([...m.permissions]);
    setEmpBranches([...m.branchIds]);
    setEmpSalary(m.salaryAmount ?? '0');
    setShowEmpModal(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPermission(member, 'employees.manage')) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setSaving(true);
    try {
      if (editingMember) {
        await updateMemberRole(
          tenant.id,
          editingMember.uid,
          {
            name: empName.trim(),
            email: empEmail.trim(),
            jobTitle: empTitle.trim(),
            role: empRole,
            permissions: empPerms,
            branchIds: empBranches,
            salaryAmount: canViewSalary ? roundCurrency(empSalary, tenant.primaryCurrency) : editingMember.salaryAmount,
          },
          member.uid,
          member.email
        );
        onNotify('success', 'Employee permissions updated.');
      } else {
        const cleanUid = empUid.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        await addMemberToTenant(
          tenant.id,
          cleanUid,
          {
            uid: cleanUid,
            tenantId: tenant.id,
            employeeCode: `EMP-${members.length + 1}`,
            name: empName.trim(),
            email: empEmail.trim(),
            jobTitle: empTitle.trim(),
            role: empRole,
            permissions: empPerms,
            branchIds: empBranches,
            warehouseIds: warehouses.map((w) => w.id),
            salaryAmount: roundCurrency(empSalary, tenant.primaryCurrency),
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          member.uid,
          member.email
        );
        onNotify('success', 'Employee added with RBAC profile.');
      }
      setShowEmpModal(false);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save employee.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('navBranches')}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Multi-branch hierarchy, warehouses, cash registers, and 10-role RBAC permissions.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('branches')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'branches'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Branches & Warehouses ({branches.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('employees')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'employees'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Employees & RBAC ({members.length})
          </button>
        </div>
      </div>

      {tab === 'branches' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowBranchModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('addBranch')}
            </button>
            <button
              type="button"
              onClick={() => {
                setWhBranchId(branches[0]?.id ?? '');
                setShowWhModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('addWarehouse')}
            </button>
            <button
              type="button"
              onClick={() => {
                setRegBranchId(branches[0]?.id ?? '');
                setRegWhId(warehouses[0]?.id ?? '');
                setShowRegModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('addRegister')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {branches.map((b) => {
              const brWh = warehouses.filter((w) => w.branchId === b.id);
              const brReg = registers.filter((r) => r.branchId === b.id);
              return (
                <div
                  key={b.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                >
                  <div>
                    <div className="font-mono text-xs text-slate-500">{b.code}</div>
                    <div className="text-base font-bold">{b.name}</div>
                    <div className="text-xs text-slate-500 mt-1">{b.address || 'Main Address'}</div>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
                    <div className="font-medium text-slate-700 dark:text-slate-300">
                      Warehouses: {brWh.map((w) => w.name).join(', ') || 'None'}
                    </div>
                    <div className="font-medium text-slate-700 dark:text-slate-300">
                      Registers: {brReg.map((r) => `${r.name} (${r.status})`).join(', ') || 'None'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            {hasPermission(member, 'employees.manage') && (
              <button
                type="button"
                onClick={openEmpCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('addEmployee')}
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Employee</th>
                  <th className="py-3 px-4 text-left font-medium">{t('role')}</th>
                  <th className="py-3 px-4 text-left font-medium">{t('permissions')}</th>
                  <th className="py-3 px-4 text-right font-medium">{t('salary')}</th>
                  <th className="py-3 px-4 text-center font-medium">{t('status')}</th>
                  <th className="py-3 px-4 text-right font-medium">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.uid} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold">{m.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {m.employeeCode ?? m.uid} · {m.email}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-medium">
                      {ROLE_DEFINITIONS[m.role]?.label ?? m.role}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {m.permissions.length} permissions · {m.branchIds.length} branches
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {canViewSalary ? moneyFmt(m.salaryAmount) : t('restricted')}
                    </td>
                    <td className="py-3 px-4 text-center font-mono uppercase text-[11px]">{m.status}</td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {hasPermission(member, 'employees.manage') && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEmpEdit(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                          >
                            <Shield className="w-3 h-3" />
                            RBAC
                          </button>
                          {m.uid !== member.uid && (
                            <button
                              type="button"
                              onClick={() =>
                                void updateMemberRole(
                                  tenant.id,
                                  m.uid,
                                  { status: m.status === 'active' ? 'inactive' : 'active' },
                                  member.uid,
                                  member.email
                                )
                              }
                              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                            >
                              {m.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Branch Modal */}
      {showBranchModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('addBranch')}</h3>
            <form onSubmit={(e) => void handleCreateBranch(e)} className="space-y-3 text-xs">
              <input
                required
                type="text"
                value={brName}
                onChange={(e) => setBrName(e.target.value)}
                placeholder="Branch Name"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                required
                type="text"
                value={brCode}
                onChange={(e) => setBrCode(e.target.value)}
                placeholder="Branch Code (e.g., BR-02)"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
              <input
                type="text"
                value={brAddress}
                onChange={(e) => setBrAddress(e.target.value)}
                placeholder="Address"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                type="text"
                value={brPhone}
                onChange={(e) => setBrPhone(e.target.value)}
                placeholder="Phone"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBranchModal(false)}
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

      {/* Warehouse Modal */}
      {showWhModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('addWarehouse')}</h3>
            <form onSubmit={(e) => void handleCreateWarehouse(e)} className="space-y-3 text-xs">
              <select
                value={whBranchId}
                onChange={(e) => setWhBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                required
                type="text"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="Warehouse Name"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                required
                type="text"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                placeholder="Warehouse Code (e.g., WH-02)"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowWhModal(false)}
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

      {/* Register Modal */}
      {showRegModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold">{t('addRegister')}</h3>
            <form onSubmit={(e) => void handleCreateRegister(e)} className="space-y-3 text-xs">
              <select
                value={regBranchId}
                onChange={(e) => setRegBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                value={regWhId}
                onChange={(e) => setRegWhId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <input
                required
                type="text"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Register Name (e.g., Express Counter 02)"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                required
                type="text"
                value={regCode}
                onChange={(e) => setRegCode(e.target.value)}
                placeholder="Code (e.g., POS-02)"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRegModal(false)}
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

      {/* Employee & Granular RBAC Modal */}
      {showEmpModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl p-6 space-y-4 my-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {editingMember ? 'Configure Employee RBAC' : t('addEmployee')}
              </h3>
              <button type="button" onClick={() => setShowEmpModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEmployee(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  type="text"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  placeholder="Employee Full Name"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <input
                  required
                  type="email"
                  value={empEmail}
                  onChange={(e) => setEmpEmail(e.target.value)}
                  placeholder="Employee Email"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <input
                  type="text"
                  value={empTitle}
                  onChange={(e) => setEmpTitle(e.target.value)}
                  placeholder="Job Title"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <select
                  value={empRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as RoleCode;
                    setEmpRole(nextRole);
                    setEmpPerms([...ROLE_DEFINITIONS[nextRole].defaultPermissions]);
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {(Object.keys(ROLE_DEFINITIONS) as RoleCode[]).map((rc) => (
                    <option key={rc} value={rc}>
                      {ROLE_DEFINITIONS[rc].label}
                    </option>
                  ))}
                </select>
                {canViewSalary && (
                  <input
                    type="number"
                    step="0.01"
                    value={empSalary}
                    onChange={(e) => setEmpSalary(e.target.value)}
                    placeholder={`Salary (${tenant.primaryCurrency})`}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                )}
              </div>

              <div>
                <div className="font-semibold mb-1.5">Assigned Branches</div>
                <div className="flex flex-wrap gap-2">
                  {branches.map((b) => (
                    <label key={b.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={empBranches.includes(b.id)}
                        onChange={(e) =>
                          setEmpBranches((prev) =>
                            e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id)
                          )
                        }
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold mb-1.5">Granular Action Permissions</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  {ALL_PERMISSIONS.map((perm) => (
                    <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer font-mono text-[11px]">
                      <input
                        type="checkbox"
                        checked={empPerms.includes(perm)}
                        onChange={(e) =>
                          setEmpPerms((prev) =>
                            e.target.checked ? [...prev, perm] : prev.filter((p) => p !== perm)
                          )
                        }
                      />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEmpModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
                >
                  {t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
