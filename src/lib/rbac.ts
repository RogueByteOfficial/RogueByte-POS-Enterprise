import type { PermissionCode, RoleCode, TenantMember } from '../types/pos.ts';

export const ALL_PERMISSIONS: PermissionCode[] = [
  'products.view',
  'products.create',
  'products.edit',
  'products.delete',
  'products.price_change',
  'pos.operate',
  'pos.discount',
  'pos.hold',
  'pos.refund',
  'pos.cancel_invoice',
  'pos.register_open',
  'pos.register_close',
  'inventory.view',
  'inventory.adjust',
  'inventory.transfer',
  'inventory.receive',
  'inventory.count',
  'branches.view',
  'branches.manage',
  'employees.view',
  'employees.manage',
  'employees.view_salary',
  'customers.view',
  'customers.manage',
  'suppliers.view',
  'suppliers.manage',
  'purchasing.view',
  'purchasing.manage',
  'expenses.view',
  'expenses.manage',
  'expenses.approve',
  'reports.view',
  'reports.financial',
  'reports.export',
  'invoices.design',
  'import_export.run',
  'backups.manage',
  'settings.manage',
  'audit.view',
];

export const ROLE_DEFINITIONS: Record<
  RoleCode,
  { label: string; description: string; defaultPermissions: PermissionCode[] }
> = {
  super_admin: {
    label: 'Super Administrator',
    description: 'Full platform and multi-tenant control across all branches and settings.',
    defaultPermissions: [...ALL_PERMISSIONS],
  },
  company_owner: {
    label: 'Company Owner',
    description: 'Complete ownership of company profile, financials, branches, and RBAC.',
    defaultPermissions: [...ALL_PERMISSIONS],
  },
  general_manager: {
    label: 'General Manager',
    description: 'Operational oversight across branches, inventory, purchasing, and reports.',
    defaultPermissions: ALL_PERMISSIONS.filter((p) => p !== 'backups.manage'),
  },
  branch_manager: {
    label: 'Branch Manager',
    description: 'Manages assigned branches, cash registers, refunds, staff, and local stock.',
    defaultPermissions: [
      'products.view',
      'products.create',
      'products.edit',
      'pos.operate',
      'pos.discount',
      'pos.hold',
      'pos.refund',
      'pos.cancel_invoice',
      'pos.register_open',
      'pos.register_close',
      'inventory.view',
      'inventory.adjust',
      'inventory.transfer',
      'inventory.receive',
      'inventory.count',
      'branches.view',
      'employees.view',
      'customers.view',
      'customers.manage',
      'suppliers.view',
      'purchasing.view',
      'purchasing.manage',
      'expenses.view',
      'expenses.manage',
      'reports.view',
      'reports.export',
    ],
  },
  cashier: {
    label: 'Cashier',
    description: 'High-speed POS checkout, held carts, customer lookup, and register shifts.',
    defaultPermissions: [
      'products.view',
      'pos.operate',
      'pos.hold',
      'pos.register_open',
      'pos.register_close',
      'customers.view',
      'customers.manage',
      'inventory.view',
    ],
  },
  inventory_manager: {
    label: 'Inventory Manager',
    description: 'Stock adjustments, warehouse transfers, goods receiving, and stock counts.',
    defaultPermissions: [
      'products.view',
      'products.create',
      'products.edit',
      'inventory.view',
      'inventory.adjust',
      'inventory.transfer',
      'inventory.receive',
      'inventory.count',
      'suppliers.view',
      'purchasing.view',
      'purchasing.manage',
      'import_export.run',
      'reports.view',
    ],
  },
  accountant: {
    label: 'Accountant',
    description: 'Financial reports, tax summaries, expense approvals, and audit trails.',
    defaultPermissions: [
      'products.view',
      'customers.view',
      'suppliers.view',
      'purchasing.view',
      'expenses.view',
      'expenses.manage',
      'expenses.approve',
      'reports.view',
      'reports.financial',
      'reports.export',
      'audit.view',
    ],
  },
  sales_manager: {
    label: 'Sales Manager',
    description: 'Pricing control, discounts, customer accounts, and sales analytics.',
    defaultPermissions: [
      'products.view',
      'products.price_change',
      'pos.operate',
      'pos.discount',
      'pos.hold',
      'pos.refund',
      'customers.view',
      'customers.manage',
      'reports.view',
      'reports.export',
      'invoices.design',
    ],
  },
  auditor: {
    label: 'Auditor',
    description: 'Read-only inspection of sales, inventory ledgers, financial reports, and audit logs.',
    defaultPermissions: [
      'products.view',
      'inventory.view',
      'branches.view',
      'employees.view',
      'customers.view',
      'suppliers.view',
      'purchasing.view',
      'expenses.view',
      'reports.view',
      'reports.financial',
      'reports.export',
      'audit.view',
    ],
  },
  custom: {
    label: 'Custom Role',
    description: 'Tailored permission set configured per employee.',
    defaultPermissions: ['products.view', 'pos.operate', 'customers.view'],
  },
};

export function hasPermission(
  member: TenantMember | null | undefined,
  permission: PermissionCode,
  branchId?: string
): boolean {
  if (!member || member.status !== 'active') return false;
  if (member.role === 'super_admin' || member.role === 'company_owner') {
    return true;
  }
  if (branchId && member.branchIds.length > 0 && !member.branchIds.includes(branchId)) {
    return false;
  }
  return member.permissions.includes(permission);
}

export function canAccessBranch(member: TenantMember | null | undefined, branchId: string): boolean {
  if (!member || member.status !== 'active') return false;
  if (member.role === 'super_admin' || member.role === 'company_owner' || member.role === 'general_manager') {
    return true;
  }
  if (member.branchIds.length === 0) return true;
  return member.branchIds.includes(branchId);
}
