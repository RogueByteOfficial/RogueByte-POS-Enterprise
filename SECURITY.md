# Security Policy — RogueByte POS

**Vendor:** Roguebyte sido  
**Website:** https://roguebyte.online  
**GitHub:** https://github.com/RogueByteOfficial  

## Architectural Security Controls

1. **Multi-Tenant Isolation**: Every tenant collection (`/tenants/{tenantId}/*`) is strictly isolated at the database rule layer (`firestore.rules`) and PostgreSQL foreign-key schema (`prisma/schema.prisma`). Cross-tenant reads or writes are denied by default.
2. **Authentication & Verified Identity**: All interactive sessions require verified user credentials (`email_verified == true`), and backend protected routes verify Bearer ID tokens via `firebase-admin` `verifyIdToken`.
3. **Granular RBAC & Salary Restriction**: Role-based and action-level permissions govern POS discounts, refunds, invoice cancellations, price edits, branch configuration, and restricted employee salary visibility.
4. **Immutable Audit & Stock Ledgers**: `inventoryMovements`, `priceHistory`, and `auditLogs` are append-only collections (`allow update, delete: if false`).
5. **Exact Decimal Financial Integrity**: All monetary and tax calculations execute via `decimal.js` (`ROUND_HALF_UP`) to prevent rounding exploits and floating-point drift.
6. **Secret Management**: Server secrets (`LICENSE_SIGNING_SECRET`, database credentials) reside exclusively in environment variables and are never embedded in client bundles.

## Reporting a Vulnerability

Please report suspected vulnerabilities responsibly via the official repository or website at https://roguebyte.online / https://github.com/RogueByteOfficial with reproduction steps, affected component, and impact assessment.

Copyright © 2026 Roguebyte sido. All rights reserved.
