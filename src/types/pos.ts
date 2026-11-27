export type CurrencyCode = 'OMR' | 'DZD' | 'USD' | 'THB';
export type LanguageCode = 'en' | 'ar' | 'th';
export type ThemeMode = 'light' | 'dark';
export type PaperSize = 'A4' | 'A5' | '80mm' | '58mm';

export type RoleCode =
  | 'super_admin'
  | 'company_owner'
  | 'general_manager'
  | 'branch_manager'
  | 'cashier'
  | 'inventory_manager'
  | 'accountant'
  | 'sales_manager'
  | 'auditor'
  | 'custom';

export type PermissionCode =
  | 'products.view'
  | 'products.create'
  | 'products.edit'
  | 'products.delete'
  | 'products.price_change'
  | 'pos.operate'
  | 'pos.discount'
  | 'pos.hold'
  | 'pos.refund'
  | 'pos.cancel_invoice'
  | 'pos.register_open'
  | 'pos.register_close'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.receive'
  | 'inventory.count'
  | 'branches.view'
  | 'branches.manage'
  | 'employees.view'
  | 'employees.manage'
  | 'employees.view_salary'
  | 'customers.view'
  | 'customers.manage'
  | 'suppliers.view'
  | 'suppliers.manage'
  | 'purchasing.view'
  | 'purchasing.manage'
  | 'expenses.view'
  | 'expenses.manage'
  | 'expenses.approve'
  | 'reports.view'
  | 'reports.financial'
  | 'reports.export'
  | 'invoices.design'
  | 'import_export.run'
  | 'backups.manage'
  | 'settings.manage'
  | 'audit.view';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  activeTenantId?: string;
  tenantIds?: string[];
  preferredLanguage: LanguageCode;
  preferredTheme: ThemeMode;
  twoFactorEnabled?: boolean;
  lastLoginAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Tenant {
  id: string;
  ownerUid: string;
  companyName: string;
  legalName?: string;
  taxNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  primaryCurrency: CurrencyCode;
  currencyPosition?: 'before' | 'after';
  thousandsSeparator?: string;
  decimalSeparator?: string;
  allowNegativeInventory: boolean;
  defaultTaxRate?: string;
  licenseStatus: 'active' | 'trial' | 'suspended';
  licensePlan?: 'starter' | 'professional' | 'enterprise';
  licenseKey?: string;
  invoicePrefix?: string;
  nextInvoiceSeq?: number;
  invoicePaperSize?: PaperSize;
  invoiceTitle?: string;
  invoiceFooter?: string;
  receiptHeader?: string;
  receiptFooter?: string;
  termsAndConditions?: string;
  dateFormat?: string;
  logoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TenantMember {
  uid: string;
  tenantId: string;
  employeeCode?: string;
  name: string;
  email: string;
  phone?: string;
  jobTitle?: string;
  role: RoleCode;
  permissions: PermissionCode[];
  branchIds: string[];
  warehouseIds?: string[];
  salaryAmount?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Branch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  address?: string;
  phone?: string;
  email?: string;
  managerName?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
}

export interface Warehouse {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  code: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
  createdAt?: unknown;
}

export interface Register {
  id: string;
  tenantId: string;
  branchId: string;
  warehouseId: string;
  name: string;
  code: string;
  status: 'open' | 'closed';
  activeSessionId?: string;
  createdAt?: unknown;
}

export interface RegisterSession {
  id: string;
  tenantId: string;
  registerId: string;
  branchId: string;
  openedByUid: string;
  openedByName?: string;
  closedByUid?: string;
  openingCash: string;
  cashIn?: string;
  cashOut?: string;
  cashSales?: string;
  cardSales?: string;
  transferSales?: string;
  creditSales?: string;
  expectedCash?: string;
  actualCash?: string;
  cashDifference?: string;
  status: 'open' | 'closed';
  openedAt?: unknown;
  closedAt?: unknown;
}

export interface Category {
  id: string;
  tenantId: string;
  name: string;
  code?: string;
  createdAt?: unknown;
}

export type ProductType = 'simple' | 'variable' | 'composite' | 'bundle' | 'service' | 'weighted';

export interface Product {
  id: string;
  tenantId: string;
  sku: string;
  barcode?: string;
  name: string;
  description?: string;
  categoryId?: string;
  categoryName?: string;
  brand?: string;
  supplierId?: string;
  productType: ProductType;
  unit: string;
  purchasePrice: string;
  sellingPrice: string;
  wholesalePrice?: string;
  minSellingPrice?: string;
  taxRate: string;
  discountRulePct?: string;
  variantLabel?: string;
  size?: string;
  color?: string;
  trackBatch?: boolean;
  trackSerial?: boolean;
  minStock?: number;
  maxStock?: number;
  status: 'active' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryBalance {
  id: string;
  tenantId: string;
  productId: string;
  warehouseId: string;
  branchId: string;
  quantity: string;
  reservedQty: string;
  batchNumber?: string;
  serialNumber?: string;
  expirationDate?: string;
  updatedAt?: unknown;
}

export type MovementType =
  | 'sale'
  | 'refund'
  | 'purchase_receive'
  | 'purchase_return'
  | 'adjustment'
  | 'transfer'
  | 'opening_stock'
  | 'reservation'
  | 'stock_count';

export interface InventoryMovement {
  id: string;
  tenantId: string;
  referenceNumber: string;
  productId: string;
  productName?: string;
  sourceWarehouseId?: string;
  destinationWarehouseId?: string;
  movementType: MovementType;
  quantityDelta: string;
  balanceAfter: string;
  userId: string;
  userName?: string;
  reason: string;
  relatedTransactionId?: string;
  createdAt?: unknown;
}

export interface PriceHistory {
  id: string;
  tenantId: string;
  productId: string;
  productName?: string;
  oldPurchasePrice?: string;
  newPurchasePrice?: string;
  oldSellingPrice: string;
  newSellingPrice: string;
  changedByUid: string;
  changedByName?: string;
  reason?: string;
  createdAt?: unknown;
}

export interface Customer {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  phone?: string;
  email?: string;
  groupName?: string;
  loyaltyPoints: number;
  creditLimit: string;
  outstandingBalance: string;
  address?: string;
  createdAt?: unknown;
}

export interface Supplier {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  outstandingBalance: string;
  address?: string;
  createdAt?: unknown;
}

export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'store_credit';

export interface SaleLineItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  purchasePrice: string;
  discountPct: string;
  taxRate: string;
  lineSubtotal: string;
  lineDiscount: string;
  lineTax: string;
  lineTotal: string;
}

export interface SalePayment {
  method: PaymentMethod;
  amount: string;
  reference?: string;
}

export interface Sale {
  id: string;
  tenantId: string;
  invoiceNumber: string;
  branchId: string;
  warehouseId: string;
  registerId?: string;
  sessionId?: string;
  cashierUid: string;
  cashierName?: string;
  customerId?: string;
  customerName?: string;
  status: 'completed' | 'held' | 'cancelled' | 'refunded' | 'partial_refund';
  currency: CurrencyCode;
  subtotal?: string;
  discountTotal?: string;
  taxTotal?: string;
  grandTotal: string;
  paidTotal?: string;
  changeDue?: string;
  costTotal?: string;
  items: SaleLineItem[];
  payments: SalePayment[];
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReturnLineItem {
  productId: string;
  name: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  refundLineTotal: string;
}

export interface ReturnOrder {
  id: string;
  tenantId: string;
  returnNumber: string;
  saleId: string;
  invoiceNumber?: string;
  branchId: string;
  warehouseId: string;
  processedByUid: string;
  processedByName?: string;
  refundTotal: string;
  refundMethod: PaymentMethod;
  reason?: string;
  items: ReturnLineItem[];
  createdAt?: unknown;
}

export interface PurchaseLineItem {
  productId: string;
  sku: string;
  name: string;
  orderedQty: string;
  receivedQty: string;
  unitCost: string;
  taxRate: string;
  lineTotal: string;
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  poNumber: string;
  supplierId: string;
  supplierName?: string;
  branchId: string;
  warehouseId: string;
  status: 'ordered' | 'partial' | 'received' | 'returned';
  subtotal?: string;
  taxTotal?: string;
  grandTotal: string;
  paidTotal?: string;
  items: PurchaseLineItem[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  tenantId: string;
  branchId: string;
  category: string;
  amount: string;
  paymentMethod: 'cash' | 'card' | 'bank_transfer';
  description?: string;
  status: 'pending' | 'approved' | 'rejected';
  recordedByUid: string;
  recordedByName?: string;
  approvedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  tenantId: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: string;
  createdAt?: unknown;
}

export interface BackupRecord {
  id: string;
  tenantId: string;
  label: string;
  recordCount: number;
  checksum: string;
  retentionDays?: number;
  createdByUid: string;
  createdAt?: unknown;
}
