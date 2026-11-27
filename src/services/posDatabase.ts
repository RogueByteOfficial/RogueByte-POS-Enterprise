import Decimal from 'decimal.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors.ts';
import { CURRENCIES, addMoney, roundCurrency, subMoney, toDecimal } from '../lib/money.ts';
import { ROLE_DEFINITIONS } from '../lib/rbac.ts';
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
  MovementType,
  PaymentMethod,
  PriceHistory,
  Product,
  PurchaseOrder,
  Register,
  RegisterSession,
  ReturnLineItem,
  ReturnOrder,
  RoleCode,
  Sale,
  SaleLineItem,
  SalePayment,
  Supplier,
  Tenant,
  TenantMember,
  ThemeMode,
  UserProfile,
  Warehouse,
} from '../types/pos.ts';

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

function clean<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export async function ensureUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  preferredLanguage?: LanguageCode;
  preferredTheme?: ThemeMode;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  const ref = doc(db, 'users', params.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      await updateDoc(ref, {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return existing;
    }
    const profile: UserProfile = {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName || params.email.split('@')[0],
      tenantIds: [],
      preferredLanguage: params.preferredLanguage ?? 'en',
      preferredTheme: params.preferredTheme ?? 'light',
      twoFactorEnabled: false,
      lastLoginAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<Pick<UserProfile, 'preferredLanguage' | 'preferredTheme' | 'activeTenantId' | 'displayName' | 'twoFactorEnabled'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), clean({ ...updates, updatedAt: serverTimestamp() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getUserTenants(user: UserProfile): Promise<Tenant[]> {
  const ids = Array.from(new Set([...(user.tenantIds ?? []), ...(user.activeTenantId ? [user.activeTenantId] : [])]));
  const results: Tenant[] = [];
  for (const tid of ids) {
    if (!tid) continue;
    try {
      const snap = await getDoc(doc(db, 'tenants', tid));
      if (snap.exists()) {
        results.push(snap.data() as Tenant);
      }
    } catch {
      // Skip inaccessible tenants cleanly
    }
  }
  return results;
}

export async function createTenantWorkspace(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  companyName: string;
  legalName?: string;
  taxNumber?: string;
  primaryCurrency: CurrencyCode;
  branchName: string;
  warehouseName: string;
  seedStarterCatalog: boolean;
}): Promise<{ tenantId: string }> {
  const tenantId = makeId('ten');
  const branchId = makeId('br');
  const warehouseId = makeId('wh');
  const registerId = makeId('reg');
  const batch = writeBatch(db);

  const tenantDoc: Tenant = clean<Tenant>({
    id: tenantId,
    ownerUid: params.ownerUid,
    companyName: params.companyName.trim(),
    legalName: params.legalName?.trim() || params.companyName.trim(),
    taxNumber: params.taxNumber?.trim() || '',
    phone: '',
    email: params.ownerEmail,
    address: '',
    primaryCurrency: params.primaryCurrency,
    currencyPosition: CURRENCIES[params.primaryCurrency].defaultPosition,
    thousandsSeparator: ',',
    decimalSeparator: '.',
    allowNegativeInventory: false,
    defaultTaxRate: '5.00',
    licenseStatus: 'active',
    licensePlan: 'enterprise',
    invoicePrefix: 'INV-',
    nextInvoiceSeq: 1001,
    invoicePaperSize: '80mm',
    invoiceTitle: 'TAX INVOICE',
    invoiceFooter: 'Thank you for your business · Powered by RogueByte POS',
    receiptHeader: params.companyName.trim(),
    receiptFooter: 'Exchange within 14 days with original receipt.',
    termsAndConditions: 'Goods sold remain subject to company return policy.',
    dateFormat: 'YYYY-MM-DD',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const ownerMember: TenantMember = {
    uid: params.ownerUid,
    tenantId,
    employeeCode: 'EMP-001',
    name: params.ownerName || params.ownerEmail.split('@')[0],
    email: params.ownerEmail,
    jobTitle: 'Company Owner',
    role: 'company_owner',
    permissions: [...ROLE_DEFINITIONS.company_owner.defaultPermissions],
    branchIds: [branchId],
    warehouseIds: [warehouseId],
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const mainBranch: Branch = {
    id: branchId,
    tenantId,
    name: params.branchName.trim() || 'Main Storefront',
    code: 'BR-01',
    address: 'Primary Commercial Location',
    phone: '',
    email: params.ownerEmail,
    managerName: params.ownerName,
    status: 'active',
    createdAt: serverTimestamp(),
  };

  const mainWarehouse: Warehouse = {
    id: warehouseId,
    tenantId,
    branchId,
    name: params.warehouseName.trim() || 'Central Warehouse',
    code: 'WH-01',
    isDefault: true,
    status: 'active',
    createdAt: serverTimestamp(),
  };

  const mainRegister: Register = {
    id: registerId,
    tenantId,
    branchId,
    warehouseId,
    name: 'Front Counter POS 01',
    code: 'POS-01',
    status: 'closed',
    createdAt: serverTimestamp(),
  };

  batch.set(doc(db, 'tenants', tenantId), tenantDoc);
  batch.set(doc(db, 'tenants', tenantId, 'members', params.ownerUid), ownerMember);
  batch.set(doc(db, 'tenants', tenantId, 'branches', branchId), mainBranch);
  batch.set(doc(db, 'tenants', tenantId, 'warehouses', warehouseId), mainWarehouse);
  batch.set(doc(db, 'tenants', tenantId, 'registers', registerId), mainRegister);

  const userRef = doc(db, 'users', params.ownerUid);
  const userSnap = await getDoc(userRef);
  const currentIds = (userSnap.exists() ? (userSnap.data() as UserProfile).tenantIds : []) ?? [];
  const nextIds = Array.from(new Set([...currentIds, tenantId])).slice(0, 25);
  batch.update(userRef, {
    activeTenantId: tenantId,
    tenantIds: nextIds,
    updatedAt: serverTimestamp(),
  });

  // Always create default walk-in/sample customer & supplier + optional starter catalog
  const walkInId = makeId('cust');
  batch.set(doc(db, 'tenants', tenantId, 'customers', walkInId), {
    id: walkInId,
    tenantId,
    code: 'CUST-001',
    name: 'Loyalty Retail Member',
    phone: '+968-9000-0001',
    email: 'vip@example.com',
    groupName: 'VIP Retail',
    loyaltyPoints: 120,
    creditLimit: roundCurrency(500, params.primaryCurrency),
    outstandingBalance: roundCurrency(0, params.primaryCurrency),
    address: 'City Center',
    createdAt: serverTimestamp(),
  } satisfies Customer);

  const supId = makeId('sup');
  batch.set(doc(db, 'tenants', tenantId, 'suppliers', supId), {
    id: supId,
    tenantId,
    code: 'SUP-001',
    name: 'Global Wholesale Supply Co.',
    phone: '+968-2400-0001',
    email: 'orders@globalsupply.example',
    taxId: 'TAX-SUP-8891',
    outstandingBalance: roundCurrency(0, params.primaryCurrency),
    address: 'Industrial Logistics Park',
    createdAt: serverTimestamp(),
  } satisfies Supplier);

  if (params.seedStarterCatalog) {
    const categories = [
      { id: makeId('cat'), name: 'Beverages & Café', code: 'BEV' },
      { id: makeId('cat'), name: 'Grocery & Pantry', code: 'GRO' },
      { id: makeId('cat'), name: 'Electronics & Accessories', code: 'ELC' },
      { id: makeId('cat'), name: 'Pharmacy & Wellness', code: 'PHM' },
    ];
    for (const c of categories) {
      batch.set(doc(db, 'tenants', tenantId, 'categories', c.id), {
        id: c.id,
        tenantId,
        name: c.name,
        code: c.code,
        createdAt: serverTimestamp(),
      } satisfies Category);
    }

    const mult = params.primaryCurrency === 'OMR' ? 0.385 : params.primaryCurrency === 'DZD' ? 135 : params.primaryCurrency === 'THB' ? 35 : 1;
    const starterItems = [
      {
        sku: 'RB-BEV-101',
        barcode: '6291001001011',
        name: 'Single-Origin Espresso Roast 250g',
        catIdx: 0,
        brand: 'RoastCraft',
        type: 'simple' as const,
        unit: 'bag',
        cost: 6.5 * mult,
        price: 12.0 * mult,
        qty: 48,
        minStock: 10,
      },
      {
        sku: 'RB-BEV-102',
        barcode: '6291001001028',
        name: 'Artisan Matcha Latte (Prepared)',
        catIdx: 0,
        brand: 'House Bar',
        type: 'service' as const,
        unit: 'cup',
        cost: 1.2 * mult,
        price: 4.5 * mult,
        qty: 999,
        minStock: 0,
      },
      {
        sku: 'RB-GRO-201',
        barcode: '6291002002018',
        name: 'Organic Extra Virgin Olive Oil 1L',
        catIdx: 1,
        brand: 'MedHarvest',
        type: 'simple' as const,
        unit: 'bottle',
        cost: 8.0 * mult,
        price: 14.5 * mult,
        qty: 32,
        minStock: 8,
      },
      {
        sku: 'RB-GRO-202',
        barcode: '6291002002025',
        name: 'Royal Medjool Dates (Weighted)',
        catIdx: 1,
        brand: 'Oasis Farms',
        type: 'weighted' as const,
        unit: 'kg',
        cost: 5.5 * mult,
        price: 9.8 * mult,
        qty: 25,
        minStock: 5,
      },
      {
        sku: 'RB-ELC-301',
        barcode: '6291003003015',
        name: 'USB-C 65W GaN Fast Charger',
        catIdx: 2,
        brand: 'VoltCore',
        type: 'variable' as const,
        unit: 'pcs',
        cost: 14.0 * mult,
        price: 29.0 * mult,
        qty: 19,
        minStock: 6,
      },
      {
        sku: 'RB-ELC-302',
        barcode: '6291003003022',
        name: 'Thermal Receipt Paper Rolls (10-Pack)',
        catIdx: 2,
        brand: 'PrintFlow',
        type: 'bundle' as const,
        unit: 'pack',
        cost: 7.0 * mult,
        price: 15.0 * mult,
        qty: 7,
        minStock: 10,
      },
      {
        sku: 'RB-PHM-401',
        barcode: '6291004004012',
        name: 'Vitamin D3 + K2 Complex 60 Caps',
        catIdx: 3,
        brand: 'PureLab',
        type: 'simple' as const,
        unit: 'box',
        cost: 9.5 * mult,
        price: 18.0 * mult,
        qty: 40,
        minStock: 12,
      },
    ];

    for (const item of starterItems) {
      const prodId = makeId('prod');
      const cat = categories[item.catIdx];
      batch.set(doc(db, 'tenants', tenantId, 'products', prodId), {
        id: prodId,
        tenantId,
        sku: item.sku,
        barcode: item.barcode,
        name: item.name,
        description: `${item.brand} commercial inventory SKU`,
        categoryId: cat.id,
        categoryName: cat.name,
        brand: item.brand,
        supplierId: supId,
        productType: item.type,
        unit: item.unit,
        purchasePrice: roundCurrency(item.cost, params.primaryCurrency),
        sellingPrice: roundCurrency(item.price, params.primaryCurrency),
        wholesalePrice: roundCurrency(item.price * 0.85, params.primaryCurrency),
        minSellingPrice: roundCurrency(item.cost * 1.1, params.primaryCurrency),
        taxRate: '5.00',
        discountRulePct: '0.00',
        trackBatch: item.catIdx === 3,
        trackSerial: false,
        minStock: item.minStock,
        maxStock: 200,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } satisfies Product);

      if (item.type !== 'service') {
        const balId = `${prodId}_${warehouseId}`;
        batch.set(doc(db, 'tenants', tenantId, 'inventoryBalances', balId), {
          id: balId,
          tenantId,
          productId: prodId,
          warehouseId,
          branchId,
          quantity: String(item.qty),
          reservedQty: '0',
          updatedAt: serverTimestamp(),
        } satisfies InventoryBalance);

        const movId = makeId('mov');
        batch.set(doc(db, 'tenants', tenantId, 'inventoryMovements', movId), {
          id: movId,
          tenantId,
          referenceNumber: `OPEN-${item.sku}`,
          productId: prodId,
          productName: item.name,
          destinationWarehouseId: warehouseId,
          movementType: 'opening_stock',
          quantityDelta: String(item.qty),
          balanceAfter: String(item.qty),
          userId: params.ownerUid,
          userName: params.ownerName,
          reason: 'Initial workspace opening stock',
          createdAt: serverTimestamp(),
        } satisfies InventoryMovement);
      }
    }
  }

  const auditId = makeId('aud');
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', auditId), {
    id: auditId,
    tenantId,
    actorUid: params.ownerUid,
    actorEmail: params.ownerEmail,
    action: 'TENANT_PROVISIONED',
    entityType: 'tenant',
    entityId: tenantId,
    details: `Created company workspace "${params.companyName}" (${params.primaryCurrency})`,
    createdAt: serverTimestamp(),
  } satisfies AuditLog);

  try {
    await batch.commit();
    return { tenantId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }
}

export function subscribeTenantCollection<T>(
  tenantId: string,
  collectionName: string,
  onData: (rows: T[]) => void,
  orderField?: string
): Unsubscribe {
  const path = `tenants/${tenantId}/${collectionName}`;
  const colRef = collection(db, 'tenants', tenantId, collectionName);
  const q = orderField ? query(colRef, orderBy(orderField, 'desc')) : query(colRef);
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as T);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeTenantDoc(
  tenantId: string,
  onData: (tenant: Tenant | null) => void
): Unsubscribe {
  const path = `tenants/${tenantId}`;
  return onSnapshot(
    doc(db, 'tenants', tenantId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as Tenant) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function writeAuditLog(params: {
  tenantId: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}): Promise<void> {
  const logId = makeId('aud');
  const path = `tenants/${params.tenantId}/auditLogs/${logId}`;
  try {
    await setDoc(
      doc(db, 'tenants', params.tenantId, 'auditLogs', logId),
      clean({
        id: logId,
        tenantId: params.tenantId,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        details: params.details.slice(0, 590),
        createdAt: serverTimestamp(),
      } satisfies AuditLog)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTenantSettings(
  tenantId: string,
  actorUid: string,
  actorEmail: string,
  updates: Partial<Tenant>
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(
      doc(db, 'tenants', tenantId),
      clean({
        ...updates,
        updatedAt: serverTimestamp(),
      })
    );
    await writeAuditLog({
      tenantId,
      actorUid,
      actorEmail,
      action: 'TENANT_SETTINGS_UPDATED',
      entityType: 'tenant',
      entityId: tenantId,
      details: `Updated fields: ${Object.keys(updates).join(', ')}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveProductWithHistory(params: {
  tenantId: string;
  currency: CurrencyCode;
  actorUid: string;
  actorName: string;
  existing?: Product | null;
  data: Omit<Product, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>;
  initialStock?: { warehouseId: string; branchId: string; quantity: string };
}): Promise<string> {
  const productId = params.existing?.id ?? makeId('prod');
  const path = `tenants/${params.tenantId}/products/${productId}`;
  const prodRef = doc(db, 'tenants', params.tenantId, 'products', productId);

  try {
    await runTransaction(db, async (tx) => {
      const payload: Product = clean({
        ...params.data,
        id: productId,
        tenantId: params.tenantId,
        purchasePrice: roundCurrency(params.data.purchasePrice, params.currency),
        sellingPrice: roundCurrency(params.data.sellingPrice, params.currency),
        wholesalePrice: params.data.wholesalePrice
          ? roundCurrency(params.data.wholesalePrice, params.currency)
          : undefined,
        minSellingPrice: params.data.minSellingPrice
          ? roundCurrency(params.data.minSellingPrice, params.currency)
          : undefined,
        taxRate: toDecimal(params.data.taxRate).toFixed(2),
        createdAt: params.existing?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (params.existing) {
        tx.update(prodRef, clean({ ...payload, createdAt: params.existing.createdAt, updatedAt: serverTimestamp() }));
        if (
          params.existing.sellingPrice !== payload.sellingPrice ||
          params.existing.purchasePrice !== payload.purchasePrice
        ) {
          const histId = makeId('ph');
          tx.set(doc(db, 'tenants', params.tenantId, 'priceHistory', histId), {
            id: histId,
            tenantId: params.tenantId,
            productId,
            productName: payload.name,
            oldPurchasePrice: params.existing.purchasePrice,
            newPurchasePrice: payload.purchasePrice,
            oldSellingPrice: params.existing.sellingPrice,
            newSellingPrice: payload.sellingPrice,
            changedByUid: params.actorUid,
            changedByName: params.actorName,
            reason: 'Catalog price update',
            createdAt: serverTimestamp(),
          } satisfies PriceHistory);
        }
      } else {
        tx.set(prodRef, payload);
        if (
          params.initialStock &&
          payload.productType !== 'service' &&
          toDecimal(params.initialStock.quantity).gt(0)
        ) {
          const balId = `${productId}_${params.initialStock.warehouseId}`;
          tx.set(doc(db, 'tenants', params.tenantId, 'inventoryBalances', balId), {
            id: balId,
            tenantId: params.tenantId,
            productId,
            warehouseId: params.initialStock.warehouseId,
            branchId: params.initialStock.branchId,
            quantity: params.initialStock.quantity,
            reservedQty: '0',
            updatedAt: serverTimestamp(),
          } satisfies InventoryBalance);

          const movId = makeId('mov');
          tx.set(doc(db, 'tenants', params.tenantId, 'inventoryMovements', movId), {
            id: movId,
            tenantId: params.tenantId,
            referenceNumber: `OPEN-${payload.sku}`,
            productId,
            productName: payload.name,
            destinationWarehouseId: params.initialStock.warehouseId,
            movementType: 'opening_stock',
            quantityDelta: params.initialStock.quantity,
            balanceAfter: params.initialStock.quantity,
            userId: params.actorUid,
            userName: params.actorName,
            reason: 'Initial product opening stock',
            createdAt: serverTimestamp(),
          } satisfies InventoryMovement);
        }
      }
    });
    return productId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordInventoryMovementTransaction(params: {
  tenantId: string;
  product: Product;
  warehouseId: string;
  branchId: string;
  destinationWarehouseId?: string;
  destinationBranchId?: string;
  movementType: MovementType;
  quantity: string;
  reason: string;
  actorUid: string;
  actorName: string;
  allowNegativeInventory: boolean;
  batchNumber?: string;
  serialNumber?: string;
  expirationDate?: string;
}): Promise<void> {
  const path = `tenants/${params.tenantId}/inventoryMovements`;
  const qtyDecimal = toDecimal(params.quantity);
  if (qtyDecimal.eq(0) && params.movementType !== 'stock_count') {
    throw new Error('Quantity delta cannot be zero.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const srcBalId = `${params.product.id}_${params.warehouseId}`;
      const srcRef = doc(db, 'tenants', params.tenantId, 'inventoryBalances', srcBalId);
      const srcSnap = await tx.get(srcRef);
      const currentQty = srcSnap.exists() ? toDecimal((srcSnap.data() as InventoryBalance).quantity) : new Decimal(0);
      const currentReserved = srcSnap.exists() ? toDecimal((srcSnap.data() as InventoryBalance).reservedQty) : new Decimal(0);

      if (params.movementType === 'transfer') {
        if (!params.destinationWarehouseId || !params.destinationBranchId) {
          throw new Error('Destination warehouse is required for transfer.');
        }
        if (params.destinationWarehouseId === params.warehouseId) {
          throw new Error('Source and destination warehouses must differ.');
        }
        const transferQty = qtyDecimal.abs();
        const nextSrc = currentQty.minus(transferQty);
        if (!params.allowNegativeInventory && nextSrc.lt(0)) {
          throw new Error(`Insufficient stock in source warehouse (${currentQty.toString()} available).`);
        }

        const dstBalId = `${params.product.id}_${params.destinationWarehouseId}`;
        const dstRef = doc(db, 'tenants', params.tenantId, 'inventoryBalances', dstBalId);
        const dstSnap = await tx.get(dstRef);
        const dstCurrent = dstSnap.exists() ? toDecimal((dstSnap.data() as InventoryBalance).quantity) : new Decimal(0);
        const dstReserved = dstSnap.exists() ? toDecimal((dstSnap.data() as InventoryBalance).reservedQty) : new Decimal(0);
        const nextDst = dstCurrent.plus(transferQty);

        tx.set(
          srcRef,
          clean({
            id: srcBalId,
            tenantId: params.tenantId,
            productId: params.product.id,
            warehouseId: params.warehouseId,
            branchId: params.branchId,
            quantity: nextSrc.toString(),
            reservedQty: currentReserved.toString(),
            updatedAt: serverTimestamp(),
          } satisfies InventoryBalance)
        );
        tx.set(
          dstRef,
          clean({
            id: dstBalId,
            tenantId: params.tenantId,
            productId: params.product.id,
            warehouseId: params.destinationWarehouseId,
            branchId: params.destinationBranchId,
            quantity: nextDst.toString(),
            reservedQty: dstReserved.toString(),
            updatedAt: serverTimestamp(),
          } satisfies InventoryBalance)
        );

        const movId = makeId('mov');
        tx.set(doc(db, 'tenants', params.tenantId, 'inventoryMovements', movId), {
          id: movId,
          tenantId: params.tenantId,
          referenceNumber: `TRF-${Date.now().toString(36).toUpperCase()}`,
          productId: params.product.id,
          productName: params.product.name,
          sourceWarehouseId: params.warehouseId,
          destinationWarehouseId: params.destinationWarehouseId,
          movementType: 'transfer',
          quantityDelta: transferQty.toString(),
          balanceAfter: nextDst.toString(),
          userId: params.actorUid,
          userName: params.actorName,
          reason: params.reason || 'Warehouse stock transfer',
          createdAt: serverTimestamp(),
        } satisfies InventoryMovement);
        return;
      }

      let delta = qtyDecimal;
      let nextQty = currentQty.plus(delta);
      let nextReserved = currentReserved;

      if (params.movementType === 'stock_count') {
        delta = qtyDecimal.minus(currentQty);
        nextQty = qtyDecimal;
      } else if (params.movementType === 'reservation') {
        nextReserved = currentReserved.plus(qtyDecimal.abs());
        nextQty = currentQty;
        delta = qtyDecimal.abs();
      }

      if (!params.allowNegativeInventory && nextQty.lt(0)) {
        throw new Error(`Negative inventory prevented (${currentQty.toString()} in stock).`);
      }

      tx.set(
        srcRef,
        clean({
          id: srcBalId,
          tenantId: params.tenantId,
          productId: params.product.id,
          warehouseId: params.warehouseId,
          branchId: params.branchId,
          quantity: nextQty.toString(),
          reservedQty: nextReserved.toString(),
          batchNumber: params.batchNumber,
          serialNumber: params.serialNumber,
          expirationDate: params.expirationDate,
          updatedAt: serverTimestamp(),
        } satisfies InventoryBalance)
      );

      const movId = makeId('mov');
      tx.set(doc(db, 'tenants', params.tenantId, 'inventoryMovements', movId), {
        id: movId,
        tenantId: params.tenantId,
        referenceNumber: `ADJ-${Date.now().toString(36).toUpperCase()}`,
        productId: params.product.id,
        productName: params.product.name,
        sourceWarehouseId: delta.lt(0) ? params.warehouseId : undefined,
        destinationWarehouseId: delta.gte(0) ? params.warehouseId : undefined,
        movementType: params.movementType,
        quantityDelta: delta.toString(),
        balanceAfter: nextQty.toString(),
        userId: params.actorUid,
        userName: params.actorName,
        reason: params.reason || 'Manual stock adjustment',
        createdAt: serverTimestamp(),
      } satisfies InventoryMovement);
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Insufficient') || error.message.includes('Negative'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function openRegisterSession(params: {
  tenantId: string;
  register: Register;
  openingCash: string;
  currency: CurrencyCode;
  actorUid: string;
  actorName: string;
}): Promise<string> {
  const sessionId = makeId('sess');
  const regRef = doc(db, 'tenants', params.tenantId, 'registers', params.register.id);
  const sessRef = doc(db, 'tenants', params.tenantId, 'registerSessions', sessionId);
  const zero = roundCurrency(0, params.currency);
  const openAmt = roundCurrency(params.openingCash, params.currency);

  try {
    await runTransaction(db, async (tx) => {
      const regSnap = await tx.get(regRef);
      if (!regSnap.exists()) throw new Error('Register not found.');
      const regData = regSnap.data() as Register;
      if (regData.status === 'open') {
        throw new Error('Register already has an active open session.');
      }

      tx.set(sessRef, {
        id: sessionId,
        tenantId: params.tenantId,
        registerId: params.register.id,
        branchId: params.register.branchId,
        openedByUid: params.actorUid,
        openedByName: params.actorName,
        openingCash: openAmt,
        cashIn: zero,
        cashOut: zero,
        cashSales: zero,
        cardSales: zero,
        transferSales: zero,
        creditSales: zero,
        expectedCash: openAmt,
        status: 'open',
        openedAt: serverTimestamp(),
      } satisfies RegisterSession);

      tx.update(regRef, {
        status: 'open',
        activeSessionId: sessionId,
      });
    });

    await writeAuditLog({
      tenantId: params.tenantId,
      actorUid: params.actorUid,
      action: 'REGISTER_OPENED',
      entityType: 'registerSession',
      entityId: sessionId,
      details: `Opened ${params.register.name} with ${openAmt} ${params.currency}`,
    });
    return sessionId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Register')) throw error;
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenantId}/registerSessions`);
  }
}

export async function adjustRegisterCash(params: {
  tenantId: string;
  session: RegisterSession;
  type: 'cash_in' | 'cash_out';
  amount: string;
  currency: CurrencyCode;
  actorUid: string;
  reason: string;
}): Promise<void> {
  const sessRef = doc(db, 'tenants', params.tenantId, 'registerSessions', params.session.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessRef);
      if (!snap.exists()) throw new Error('Session not found.');
      const s = snap.data() as RegisterSession;
      if (s.status !== 'open') throw new Error('Register session is closed.');

      const amt = roundCurrency(params.amount, params.currency);
      const nextCashIn = params.type === 'cash_in' ? addMoney(s.cashIn ?? '0', amt, params.currency) : s.cashIn ?? '0';
      const nextCashOut = params.type === 'cash_out' ? addMoney(s.cashOut ?? '0', amt, params.currency) : s.cashOut ?? '0';
      const expected = subMoney(
        addMoney(addMoney(s.openingCash, nextCashIn, params.currency), s.cashSales ?? '0', params.currency),
        nextCashOut,
        params.currency
      );

      tx.update(sessRef, {
        cashIn: nextCashIn,
        cashOut: nextCashOut,
        expectedCash: expected,
      });
    });
    await writeAuditLog({
      tenantId: params.tenantId,
      actorUid: params.actorUid,
      action: params.type === 'cash_in' ? 'REGISTER_CASH_IN' : 'REGISTER_CASH_OUT',
      entityType: 'registerSession',
      entityId: params.session.id,
      details: `${params.type} ${params.amount}: ${params.reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/registerSessions/${params.session.id}`);
  }
}

export async function closeRegisterSession(params: {
  tenantId: string;
  register: Register;
  session: RegisterSession;
  actualCash: string;
  currency: CurrencyCode;
  actorUid: string;
}): Promise<{ expectedCash: string; cashDifference: string }> {
  const sessRef = doc(db, 'tenants', params.tenantId, 'registerSessions', params.session.id);
  const regRef = doc(db, 'tenants', params.tenantId, 'registers', params.register.id);

  try {
    let result = { expectedCash: '0', cashDifference: '0' };
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessRef);
      if (!snap.exists()) throw new Error('Session not found.');
      const s = snap.data() as RegisterSession;
      if (s.status !== 'open') throw new Error('Session already closed.');

      const expected = subMoney(
        addMoney(addMoney(s.openingCash, s.cashIn ?? '0', params.currency), s.cashSales ?? '0', params.currency),
        s.cashOut ?? '0',
        params.currency
      );
      const actual = roundCurrency(params.actualCash, params.currency);
      const diff = subMoney(actual, expected, params.currency);
      result = { expectedCash: expected, cashDifference: diff };

      tx.update(sessRef, {
        closedByUid: params.actorUid,
        expectedCash: expected,
        actualCash: actual,
        cashDifference: diff,
        status: 'closed',
        closedAt: serverTimestamp(),
      });

      tx.update(regRef, {
        status: 'closed',
        activeSessionId: '',
      });
    });

    await writeAuditLog({
      tenantId: params.tenantId,
      actorUid: params.actorUid,
      action: 'REGISTER_CLOSED',
      entityType: 'registerSession',
      entityId: params.session.id,
      details: `Closed ${params.register.name}. Expected ${result.expectedCash}, Variance ${result.cashDifference}`,
    });
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/registerSessions/${params.session.id}`);
  }
}

export async function completeSaleTransaction(params: {
  tenant: Tenant;
  branchId: string;
  warehouseId: string;
  registerId?: string;
  sessionId?: string;
  cashierUid: string;
  cashierName: string;
  customer?: Customer | null;
  items: SaleLineItem[];
  productTypes: Record<string, string>;
  payments: SalePayment[];
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  paidTotal: string;
  changeDue: string;
  costTotal: string;
  status: 'completed' | 'held';
  resumedFromHeldSaleId?: string;
  notes?: string;
}): Promise<Sale> {
  const saleId = params.resumedFromHeldSaleId ?? makeId('sale');
  const tenantRef = doc(db, 'tenants', params.tenant.id);
  const saleRef = doc(db, 'tenants', params.tenant.id, 'sales', saleId);

  try {
    let createdSale!: Sale;

    await runTransaction(db, async (tx) => {
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) throw new Error('Company tenant not found.');
      const tData = tenantSnap.data() as Tenant;
      const seq = tData.nextInvoiceSeq ?? 1001;
      const prefix = tData.invoicePrefix ?? 'INV-';
      const invoiceNumber =
        params.status === 'held' ? `HOLD-${seq}` : `${prefix}${String(seq).padStart(5, '0')}`;

      // Read all balances first (Firestore transactions require reads before writes)
      const balanceSnaps: Array<{
        item: SaleLineItem;
        balRef: ReturnType<typeof doc>;
        currentQty: Decimal;
        currentReserved: Decimal;
      }> = [];

      if (params.status === 'completed') {
        for (const item of params.items) {
          if (params.productTypes[item.productId] === 'service') continue;
          const balId = `${item.productId}_${params.warehouseId}`;
          const balRef = doc(db, 'tenants', params.tenant.id, 'inventoryBalances', balId);
          const snap = await tx.get(balRef);
          const currentQty = snap.exists() ? toDecimal((snap.data() as InventoryBalance).quantity) : new Decimal(0);
          const currentReserved = snap.exists() ? toDecimal((snap.data() as InventoryBalance).reservedQty) : new Decimal(0);
          const nextQty = currentQty.minus(toDecimal(item.quantity));
          if (!tData.allowNegativeInventory && nextQty.lt(0)) {
            throw new Error(`Insufficient stock for ${item.name} (${currentQty.toString()} available).`);
          }
          balanceSnaps.push({ item, balRef, currentQty, currentReserved });
        }
      }

      let sessData: RegisterSession | null = null;
      const sessRef = params.sessionId
        ? doc(db, 'tenants', params.tenant.id, 'registerSessions', params.sessionId)
        : null;
      if (params.status === 'completed' && sessRef) {
        const sSnap = await tx.get(sessRef);
        if (sSnap.exists() && (sSnap.data() as RegisterSession).status === 'open') {
          sessData = sSnap.data() as RegisterSession;
        }
      }

      let custData: Customer | null = null;
      const custRef = params.customer
        ? doc(db, 'tenants', params.tenant.id, 'customers', params.customer.id)
        : null;
      if (params.status === 'completed' && custRef) {
        const cSnap = await tx.get(custRef);
        if (cSnap.exists()) custData = cSnap.data() as Customer;
      }

      // Apply inventory deductions & ledger entries
      if (params.status === 'completed') {
        for (const entry of balanceSnaps) {
          const soldQty = toDecimal(entry.item.quantity);
          const nextQty = entry.currentQty.minus(soldQty);
          tx.set(
            entry.balRef,
            clean({
              id: `${entry.item.productId}_${params.warehouseId}`,
              tenantId: params.tenant.id,
              productId: entry.item.productId,
              warehouseId: params.warehouseId,
              branchId: params.branchId,
              quantity: nextQty.toString(),
              reservedQty: entry.currentReserved.toString(),
              updatedAt: serverTimestamp(),
            } satisfies InventoryBalance)
          );

          const movId = makeId('mov');
          tx.set(doc(db, 'tenants', params.tenant.id, 'inventoryMovements', movId), {
            id: movId,
            tenantId: params.tenant.id,
            referenceNumber: invoiceNumber,
            productId: entry.item.productId,
            productName: entry.item.name,
            sourceWarehouseId: params.warehouseId,
            movementType: 'sale',
            quantityDelta: soldQty.negated().toString(),
            balanceAfter: nextQty.toString(),
            userId: params.cashierUid,
            userName: params.cashierName,
            reason: `POS Sale ${invoiceNumber}`,
            relatedTransactionId: saleId,
            createdAt: serverTimestamp(),
          } satisfies InventoryMovement);
        }

        // Update register session totals
        if (sessRef && sessData) {
          let cashAdd = '0';
          let cardAdd = '0';
          let transferAdd = '0';
          let creditAdd = '0';
          for (const p of params.payments) {
            if (p.method === 'cash') {
              // Net cash added to drawer = cash tendered minus change returned
              const netCash = subMoney(p.amount, params.changeDue, params.tenant.primaryCurrency);
              cashAdd = addMoney(cashAdd, Decimal.max(toDecimal(netCash), 0).toString(), params.tenant.primaryCurrency);
            } else if (p.method === 'card') {
              cardAdd = addMoney(cardAdd, p.amount, params.tenant.primaryCurrency);
            } else if (p.method === 'bank_transfer') {
              transferAdd = addMoney(transferAdd, p.amount, params.tenant.primaryCurrency);
            } else if (p.method === 'store_credit') {
              creditAdd = addMoney(creditAdd, p.amount, params.tenant.primaryCurrency);
            }
          }
          const nextCashSales = addMoney(sessData.cashSales ?? '0', cashAdd, params.tenant.primaryCurrency);
          const nextCardSales = addMoney(sessData.cardSales ?? '0', cardAdd, params.tenant.primaryCurrency);
          const nextTransferSales = addMoney(sessData.transferSales ?? '0', transferAdd, params.tenant.primaryCurrency);
          const nextCreditSales = addMoney(sessData.creditSales ?? '0', creditAdd, params.tenant.primaryCurrency);
          const nextExpected = subMoney(
            addMoney(
              addMoney(sessData.openingCash, sessData.cashIn ?? '0', params.tenant.primaryCurrency),
              nextCashSales,
              params.tenant.primaryCurrency
            ),
            sessData.cashOut ?? '0',
            params.tenant.primaryCurrency
          );

          tx.update(sessRef, {
            cashSales: nextCashSales,
            cardSales: nextCardSales,
            transferSales: nextTransferSales,
            creditSales: nextCreditSales,
            expectedCash: nextExpected,
          });
        }

        // Update customer loyalty & credit balance if applicable
        if (custRef && custData) {
          const earnedPoints = Math.floor(toDecimal(params.grandTotal).div(10).toNumber());
          const creditUsed = params.payments
            .filter((p) => p.method === 'store_credit')
            .reduce((acc, p) => acc.plus(toDecimal(p.amount)), new Decimal(0));
          const unpaidBalance = Decimal.max(toDecimal(params.grandTotal).minus(toDecimal(params.paidTotal)), 0);
          const nextOutstanding = addMoney(
            custData.outstandingBalance,
            creditUsed.plus(unpaidBalance).toString(),
            params.tenant.primaryCurrency
          );
          tx.update(custRef, {
            loyaltyPoints: custData.loyaltyPoints + Math.max(earnedPoints, 0),
            outstandingBalance: nextOutstanding,
          });
        }
      }

      tx.update(tenantRef, {
        nextInvoiceSeq: seq + 1,
        updatedAt: serverTimestamp(),
      });

      createdSale = clean({
        id: saleId,
        tenantId: params.tenant.id,
        invoiceNumber,
        branchId: params.branchId,
        warehouseId: params.warehouseId,
        registerId: params.registerId,
        sessionId: params.sessionId,
        cashierUid: params.cashierUid,
        cashierName: params.cashierName,
        customerId: params.customer?.id,
        customerName: params.customer?.name ?? 'Walk-in Customer',
        status: params.status,
        currency: params.tenant.primaryCurrency,
        subtotal: params.subtotal,
        discountTotal: params.discountTotal,
        taxTotal: params.taxTotal,
        grandTotal: params.grandTotal,
        paidTotal: params.paidTotal,
        changeDue: params.changeDue,
        costTotal: params.costTotal,
        items: params.items,
        payments: params.payments,
        notes: params.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } satisfies Sale);

      if (params.resumedFromHeldSaleId) {
        tx.update(saleRef, {
          ...createdSale,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(saleRef, createdSale);
      }

      const audId = makeId('aud');
      tx.set(doc(db, 'tenants', params.tenant.id, 'auditLogs', audId), {
        id: audId,
        tenantId: params.tenant.id,
        actorUid: params.cashierUid,
        action: params.status === 'held' ? 'SALE_HELD' : 'SALE_COMPLETED',
        entityType: 'sale',
        entityId: saleId,
        details: `${invoiceNumber} · ${params.grandTotal} ${params.tenant.primaryCurrency}`,
        createdAt: serverTimestamp(),
      } satisfies AuditLog);
    });

    return createdSale;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Insufficient stock')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenant.id}/sales/${saleId}`);
  }
}

export async function processReturnTransaction(params: {
  tenant: Tenant;
  sale: Sale;
  itemsToReturn: ReturnLineItem[];
  productTypes: Record<string, string>;
  refundMethod: PaymentMethod;
  refundTotal: string;
  reason: string;
  actorUid: string;
  actorName: string;
  isFullRefund: boolean;
}): Promise<ReturnOrder> {
  const returnId = makeId('ret');
  const returnNumber = `RET-${Date.now().toString(36).toUpperCase()}`;
  const saleRef = doc(db, 'tenants', params.tenant.id, 'sales', params.sale.id);
  const retRef = doc(db, 'tenants', params.tenant.id, 'returns', returnId);

  try {
    let createdReturn!: ReturnOrder;

    await runTransaction(db, async (tx) => {
      const saleSnap = await tx.get(saleRef);
      if (!saleSnap.exists()) throw new Error('Original sale not found.');
      const existingSale = saleSnap.data() as Sale;
      if (existingSale.status === 'refunded' || existingSale.status === 'cancelled') {
        throw new Error('Sale has already been refunded or cancelled.');
      }

      const balReads: Array<{
        line: ReturnLineItem;
        balRef: ReturnType<typeof doc>;
        currentQty: Decimal;
        currentReserved: Decimal;
      }> = [];

      for (const line of params.itemsToReturn) {
        if (params.productTypes[line.productId] === 'service') continue;
        const balId = `${line.productId}_${existingSale.warehouseId}`;
        const balRef = doc(db, 'tenants', params.tenant.id, 'inventoryBalances', balId);
        const snap = await tx.get(balRef);
        const currentQty = snap.exists() ? toDecimal((snap.data() as InventoryBalance).quantity) : new Decimal(0);
        const currentReserved = snap.exists() ? toDecimal((snap.data() as InventoryBalance).reservedQty) : new Decimal(0);
        balReads.push({ line, balRef, currentQty, currentReserved });
      }

      for (const entry of balReads) {
        const retQty = toDecimal(entry.line.quantity);
        const nextQty = entry.currentQty.plus(retQty);
        tx.set(
          entry.balRef,
          clean({
            id: `${entry.line.productId}_${existingSale.warehouseId}`,
            tenantId: params.tenant.id,
            productId: entry.line.productId,
            warehouseId: existingSale.warehouseId,
            branchId: existingSale.branchId,
            quantity: nextQty.toString(),
            reservedQty: entry.currentReserved.toString(),
            updatedAt: serverTimestamp(),
          } satisfies InventoryBalance)
        );

        const movId = makeId('mov');
        tx.set(doc(db, 'tenants', params.tenant.id, 'inventoryMovements', movId), {
          id: movId,
          tenantId: params.tenant.id,
          referenceNumber: returnNumber,
          productId: entry.line.productId,
          productName: entry.line.name,
          destinationWarehouseId: existingSale.warehouseId,
          movementType: 'refund',
          quantityDelta: retQty.toString(),
          balanceAfter: nextQty.toString(),
          userId: params.actorUid,
          userName: params.actorName,
          reason: `Refund for ${existingSale.invoiceNumber}: ${params.reason}`,
          relatedTransactionId: returnId,
          createdAt: serverTimestamp(),
        } satisfies InventoryMovement);
      }

      tx.update(saleRef, {
        status: params.isFullRefund ? 'refunded' : 'partial_refund',
        updatedAt: serverTimestamp(),
      });

      createdReturn = {
        id: returnId,
        tenantId: params.tenant.id,
        returnNumber,
        saleId: existingSale.id,
        invoiceNumber: existingSale.invoiceNumber,
        branchId: existingSale.branchId,
        warehouseId: existingSale.warehouseId,
        processedByUid: params.actorUid,
        processedByName: params.actorName,
        refundTotal: roundCurrency(params.refundTotal, params.tenant.primaryCurrency),
        refundMethod: params.refundMethod,
        reason: params.reason || 'Customer return',
        items: params.itemsToReturn,
        createdAt: serverTimestamp(),
      };
      tx.set(retRef, createdReturn);

      const audId = makeId('aud');
      tx.set(doc(db, 'tenants', params.tenant.id, 'auditLogs', audId), {
        id: audId,
        tenantId: params.tenant.id,
        actorUid: params.actorUid,
        action: 'SALE_REFUNDED',
        entityType: 'return',
        entityId: returnId,
        details: `${returnNumber} against ${existingSale.invoiceNumber} · ${createdReturn.refundTotal} ${params.tenant.primaryCurrency}`,
        createdAt: serverTimestamp(),
      } satisfies AuditLog);
    });

    return createdReturn;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already been')) throw error;
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenant.id}/returns/${returnId}`);
  }
}

export async function receivePurchaseOrderTransaction(params: {
  tenantId: string;
  po: PurchaseOrder;
  receivedQuantities: Record<string, string>;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const poRef = doc(db, 'tenants', params.tenantId, 'purchases', params.po.id);
  try {
    await runTransaction(db, async (tx) => {
      const poSnap = await tx.get(poRef);
      if (!poSnap.exists()) throw new Error('Purchase order not found.');
      const poData = poSnap.data() as PurchaseOrder;

      const balReads: Array<{
        productId: string;
        name: string;
        delta: Decimal;
        balRef: ReturnType<typeof doc>;
        currentQty: Decimal;
        currentReserved: Decimal;
      }> = [];

      const updatedItems = poData.items.map((item) => {
        const addQty = toDecimal(params.receivedQuantities[item.productId] ?? '0');
        const nextReceived = toDecimal(item.receivedQty).plus(addQty);
        return {
          ...item,
          receivedQty: nextReceived.toString(),
          addQty,
        };
      });

      for (const item of updatedItems) {
        if (item.addQty.lte(0)) continue;
        const balId = `${item.productId}_${poData.warehouseId}`;
        const balRef = doc(db, 'tenants', params.tenantId, 'inventoryBalances', balId);
        const snap = await tx.get(balRef);
        const currentQty = snap.exists() ? toDecimal((snap.data() as InventoryBalance).quantity) : new Decimal(0);
        const currentReserved = snap.exists() ? toDecimal((snap.data() as InventoryBalance).reservedQty) : new Decimal(0);
        balReads.push({
          productId: item.productId,
          name: item.name,
          delta: item.addQty,
          balRef,
          currentQty,
          currentReserved,
        });
      }

      for (const entry of balReads) {
        const nextQty = entry.currentQty.plus(entry.delta);
        tx.set(
          entry.balRef,
          clean({
            id: `${entry.productId}_${poData.warehouseId}`,
            tenantId: params.tenantId,
            productId: entry.productId,
            warehouseId: poData.warehouseId,
            branchId: poData.branchId,
            quantity: nextQty.toString(),
            reservedQty: entry.currentReserved.toString(),
            updatedAt: serverTimestamp(),
          } satisfies InventoryBalance)
        );

        const movId = makeId('mov');
        tx.set(doc(db, 'tenants', params.tenantId, 'inventoryMovements', movId), {
          id: movId,
          tenantId: params.tenantId,
          referenceNumber: poData.poNumber,
          productId: entry.productId,
          productName: entry.name,
          destinationWarehouseId: poData.warehouseId,
          movementType: 'purchase_receive',
          quantityDelta: entry.delta.toString(),
          balanceAfter: nextQty.toString(),
          userId: params.actorUid,
          userName: params.actorName,
          reason: `Goods received from ${poData.poNumber}`,
          relatedTransactionId: poData.id,
          createdAt: serverTimestamp(),
        } satisfies InventoryMovement);
      }

      const allReceived = updatedItems.every((i) => toDecimal(i.receivedQty).gte(toDecimal(i.orderedQty)));
      const cleanItems = updatedItems.map(({ addQty: _omit, ...rest }) => rest);

      tx.update(poRef, {
        status: allReceived ? 'received' : 'partial',
        items: cleanItems,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/purchases/${params.po.id}`);
  }
}

export async function createEntityDoc<T extends Record<string, unknown>>(
  tenantId: string,
  collectionName: string,
  id: string,
  data: T
): Promise<void> {
  const path = `tenants/${tenantId}/${collectionName}/${id}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, collectionName, id), clean(data));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEntityDoc<T extends object>(
  tenantId: string,
  collectionName: string,
  id: string,
  data: Partial<T>
): Promise<void> {
  const path = `tenants/${tenantId}/${collectionName}/${id}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId, collectionName, id), clean(data) as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEntityDoc(
  tenantId: string,
  collectionName: string,
  id: string
): Promise<void> {
  const path = `tenants/${tenantId}/${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, collectionName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addMemberToTenant(
  tenantId: string,
  memberUid: string,
  member: TenantMember,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `tenants/${tenantId}/members/${memberUid}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'members', memberUid), clean(member));
    await writeAuditLog({
      tenantId,
      actorUid,
      actorEmail,
      action: 'EMPLOYEE_ADDED',
      entityType: 'member',
      entityId: memberUid,
      details: `Added ${member.name} (${member.role})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemberRole(
  tenantId: string,
  memberUid: string,
  updates: Partial<TenantMember>,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `tenants/${tenantId}/members/${memberUid}`;
  try {
    await updateDoc(
      doc(db, 'tenants', tenantId, 'members', memberUid),
      clean({ ...updates, updatedAt: serverTimestamp() })
    );
    await writeAuditLog({
      tenantId,
      actorUid,
      actorEmail,
      action: 'RBAC_MEMBER_UPDATED',
      entityType: 'member',
      entityId: memberUid,
      details: `Updated ${Object.keys(updates).join(', ')}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function exportTenantSnapshot(tenantId: string): Promise<{
  exportedAt: string;
  tenantId: string;
  collections: Record<string, unknown[]>;
  recordCount: number;
}> {
  const cols = [
    'branches',
    'warehouses',
    'registers',
    'categories',
    'products',
    'inventoryBalances',
    'inventoryMovements',
    'customers',
    'suppliers',
    'sales',
    'returns',
    'purchases',
    'expenses',
  ];
  const collections: Record<string, unknown[]> = {};
  let recordCount = 0;
  for (const name of cols) {
    const snap = await getDocs(collection(db, 'tenants', tenantId, name));
    const rows = snap.docs.map((d) => d.data());
    collections[name] = rows;
    recordCount += rows.length;
  }
  return {
    exportedAt: new Date().toISOString(),
    tenantId,
    collections,
    recordCount,
  };
}

export async function recordBackupMetadata(params: {
  tenantId: string;
  label: string;
  recordCount: number;
  checksum: string;
  retentionDays: number;
  actorUid: string;
}): Promise<void> {
  const backupId = makeId('bak');
  const path = `tenants/${params.tenantId}/backups/${backupId}`;
  try {
    await setDoc(doc(db, 'tenants', params.tenantId, 'backups', backupId), {
      id: backupId,
      tenantId: params.tenantId,
      label: params.label,
      recordCount: params.recordCount,
      checksum: params.checksum,
      retentionDays: params.retentionDays,
      createdByUid: params.actorUid,
      createdAt: serverTimestamp(),
    } satisfies BackupRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function getPermissionsForRole(role: RoleCode): TenantMember['permissions'] {
  return [...(ROLE_DEFINITIONS[role]?.defaultPermissions ?? ROLE_DEFINITIONS.custom.defaultPermissions)];
}
