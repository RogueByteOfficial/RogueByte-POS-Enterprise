-- RogueByte POS — Initial PostgreSQL Relational Migration
-- Copyright © 2026 Roguebyte sido. All rights reserved.

CREATE TYPE "CurrencyCode" AS ENUM ('OMR', 'DZD', 'USD', 'THB');
CREATE TYPE "LanguageCode" AS ENUM ('en', 'ar', 'th');
CREATE TYPE "RoleCode" AS ENUM (
  'super_admin', 'company_owner', 'general_manager', 'branch_manager',
  'cashier', 'inventory_manager', 'accountant', 'sales_manager', 'auditor', 'custom'
);
CREATE TYPE "ProductType" AS ENUM ('simple', 'variable', 'composite', 'bundle', 'service', 'weighted');
CREATE TYPE "ProductStatus" AS ENUM ('active', 'archived');
CREATE TYPE "MovementType" AS ENUM (
  'sale', 'refund', 'purchase_receive', 'purchase_return',
  'adjustment', 'transfer', 'opening_stock', 'reservation', 'stock_count'
);
CREATE TYPE "SaleStatus" AS ENUM ('completed', 'held', 'cancelled', 'refunded', 'partial_refund');
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'card', 'bank_transfer', 'store_credit');

CREATE TABLE "Tenant" (
  "id" TEXT PRIMARY KEY,
  "ownerUid" TEXT NOT NULL,
  "companyName" TEXT NOT NULL,
  "legalName" TEXT,
  "taxNumber" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "address" TEXT,
  "primaryCurrency" "CurrencyCode" NOT NULL DEFAULT 'USD',
  "currencyPosition" TEXT NOT NULL DEFAULT 'before',
  "thousandsSeparator" TEXT NOT NULL DEFAULT ',',
  "decimalSeparator" TEXT NOT NULL DEFAULT '.',
  "allowNegativeInventory" BOOLEAN NOT NULL DEFAULT FALSE,
  "defaultTaxRate" NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  "licenseStatus" TEXT NOT NULL DEFAULT 'active',
  "licensePlan" TEXT NOT NULL DEFAULT 'enterprise',
  "licenseKey" TEXT,
  "invoicePrefix" TEXT NOT NULL DEFAULT 'INV-',
  "nextInvoiceSeq" INTEGER NOT NULL DEFAULT 1001,
  "invoicePaperSize" TEXT NOT NULL DEFAULT '80mm',
  "invoiceTitle" TEXT NOT NULL DEFAULT 'TAX INVOICE',
  "invoiceFooter" TEXT,
  "receiptHeader" TEXT,
  "receiptFooter" TEXT,
  "termsAndConditions" TEXT,
  "dateFormat" TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "UserAccount" (
  "id" TEXT PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "preferredLanguage" "LanguageCode" NOT NULL DEFAULT 'en',
  "preferredTheme" TEXT NOT NULL DEFAULT 'light',
  "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "twoFactorSecret" TEXT,
  "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  "lastLoginAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "TenantMember" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "UserAccount"("id") ON DELETE CASCADE,
  "employeeCode" TEXT,
  "jobTitle" TEXT,
  "role" "RoleCode" NOT NULL DEFAULT 'cashier',
  "permissions" TEXT[] NOT NULL DEFAULT '{}',
  "branchIds" TEXT[] NOT NULL DEFAULT '{}',
  "warehouseIds" TEXT[] NOT NULL DEFAULT '{}',
  "salaryAmount" NUMERIC(18,3),
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "userId")
);

CREATE TABLE "Branch" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "address" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "managerName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "code")
);

CREATE TABLE "Warehouse" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "branchId" TEXT NOT NULL REFERENCES "Branch"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT FALSE,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "code")
);

CREATE TABLE "Category" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Product" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "sku" TEXT NOT NULL,
  "barcode" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "categoryId" TEXT REFERENCES "Category"("id") ON DELETE SET NULL,
  "brand" TEXT,
  "supplierId" TEXT,
  "productType" "ProductType" NOT NULL DEFAULT 'simple',
  "unit" TEXT NOT NULL DEFAULT 'pcs',
  "purchasePrice" NUMERIC(18,3) NOT NULL,
  "sellingPrice" NUMERIC(18,3) NOT NULL,
  "wholesalePrice" NUMERIC(18,3),
  "minSellingPrice" NUMERIC(18,3),
  "taxRate" NUMERIC(5,2) NOT NULL DEFAULT 0,
  "discountRulePct" NUMERIC(5,2),
  "trackBatch" BOOLEAN NOT NULL DEFAULT FALSE,
  "trackSerial" BOOLEAN NOT NULL DEFAULT FALSE,
  "minStock" INTEGER NOT NULL DEFAULT 0,
  "maxStock" INTEGER NOT NULL DEFAULT 0,
  "status" "ProductStatus" NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "sku")
);

CREATE TABLE "InventoryBalance" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,
  "warehouseId" TEXT NOT NULL REFERENCES "Warehouse"("id") ON DELETE CASCADE,
  "branchId" TEXT NOT NULL,
  "quantity" NUMERIC(18,4) NOT NULL,
  "reservedQty" NUMERIC(18,4) NOT NULL DEFAULT 0,
  "batchNumber" TEXT,
  "serialNumber" TEXT,
  "expirationDate" TEXT,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("productId", "warehouseId")
);

CREATE TABLE "InventoryMovement" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "referenceNumber" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "sourceWarehouseId" TEXT,
  "destinationWarehouseId" TEXT,
  "movementType" "MovementType" NOT NULL,
  "quantityDelta" NUMERIC(18,4) NOT NULL,
  "balanceAfter" NUMERIC(18,4) NOT NULL,
  "userId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "relatedTransactionId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Sale" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "invoiceNumber" TEXT NOT NULL,
  "branchId" TEXT NOT NULL REFERENCES "Branch"("id") ON DELETE RESTRICT,
  "warehouseId" TEXT NOT NULL,
  "cashierUid" TEXT NOT NULL,
  "customerId" TEXT,
  "status" "SaleStatus" NOT NULL DEFAULT 'completed',
  "currency" "CurrencyCode" NOT NULL,
  "subtotal" NUMERIC(18,3) NOT NULL,
  "discountTotal" NUMERIC(18,3) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18,3) NOT NULL DEFAULT 0,
  "grandTotal" NUMERIC(18,3) NOT NULL,
  "paidTotal" NUMERIC(18,3) NOT NULL DEFAULT 0,
  "changeDue" NUMERIC(18,3) NOT NULL DEFAULT 0,
  "costTotal" NUMERIC(18,3) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "invoiceNumber")
);

CREATE INDEX "idx_product_tenant_barcode" ON "Product"("tenantId", "barcode");
CREATE INDEX "idx_ledger_tenant_product" ON "InventoryMovement"("tenantId", "productId");
CREATE INDEX "idx_sale_tenant_branch" ON "Sale"("tenantId", "branchId");
