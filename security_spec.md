# RogueByte POS — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every business record resides under `/tenants/{tenantId}/...`. A user who is not an active member of `{tenantId}` (and not the bootstrapped platform admin) cannot read, list, create, update, or delete any document in that tenant.
2. **No Self-Assigned Roles or Privilege Escalation**: A user cannot create or modify their own `/tenants/{tenantId}/members/{uid}` role/permissions unless they are the tenant owner (`ownerUid == request.auth.uid`) or hold `employees.manage` permission verified from an existing trusted member document.
3. **Immutable Ledgers & Audit Trails**: `inventoryMovements`, `priceHistory`, and `auditLogs` are append-only (`allow create`, `allow update, delete: if false`).
4. **Finalized Invoice Protection**: Completed sales cannot have line items, totals, or invoice numbers silently rewritten; state transitions are constrained to `held -> completed | cancelled` and `completed -> partial_refund | refunded`.
5. **Strict Server Timestamps & Bounded Arrays**: All `createdAt`/`updatedAt` timestamps on write must equal `request.time`, IDs must match `^[a-zA-Z0-9_\-]+$`, strings have explicit `.size()` caps, and arrays (`items`, `payments`, `permissions`, `branchIds`, `warehouseIds`) are strictly bounded.
6. **Email Verification**: All mutations and tenant reads require `request.auth != null && request.auth.token.email_verified == true`.

## 2. Dirty Dozen Adversarial Payloads
1. **Cross-Tenant Read/Write**: Authenticated user of Tenant A attempts `get/list/create` on `/tenants/tenant_B/products/prod_1`. Expected: `PERMISSION_DENIED`.
2. **Self-Privilege Escalation on Member Update**: Cashier updates `/tenants/t1/members/{myUid}` setting `role: "company_owner"` or `permissions: ["settings.manage"]`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Spoof**: User with `email_verified: false` attempts write on `/tenants/t1/sales/s1`. Expected: `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Member creates product with unexpected ghost field `isVerified: true` bypassing `keys().hasOnly(...)`. Expected: `PERMISSION_DENIED`.
5. **Ledger Tampering**: Authenticated manager attempts `update` or `delete` on `/tenants/t1/inventoryMovements/mov_1`. Expected: `PERMISSION_DENIED`.
6. **Audit Log Deletion**: Tenant owner attempts `delete` on `/tenants/t1/auditLogs/log_1`. Expected: `PERMISSION_DENIED`.
7. **Finalized Invoice Tampering**: Cashier updates `grandTotal` on a `completed` sale. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning**: User writes doc with 1,500-char ID or invalid characters `../admin`. Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Spoofing**: User creates sale with backdated `createdAt` not equal to `request.time`. Expected: `PERMISSION_DENIED`.
10. **PII Cross-User Read**: User A attempts `get` on `/users/user_B`. Expected: `PERMISSION_DENIED`.
11. **Unbounded Array Bomb**: User submits sale with 500 items or member with 500 permissions. Expected: `PERMISSION_DENIED`.
12. **Unauthorized Price Change**: Cashier without `products.price_change` updates `sellingPrice` on a product. Expected: `PERMISSION_DENIED`.
