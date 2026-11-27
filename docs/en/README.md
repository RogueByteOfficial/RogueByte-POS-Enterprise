# RogueByte POS — Enterprise Operations & Deployment Guide (English)

**Product Name:** RogueByte POS  
**Developer / Brand:** Roguebyte sido  
**Official Website:** https://roguebyte.online  
**GitHub:** https://github.com/RogueByteOfficial  
**Support / Donations:** https://ko-fi.com/roguebyte  
**Copyright:** Copyright © 2026 Roguebyte sido. All rights reserved.

---

## 1. System Requirements

- **Runtime:** Node.js 22 LTS or newer, npm 10+
- **Browser Clients:** Chrome, Edge, Safari, or Firefox (desktop, tablet, and touchscreen POS terminals)
- **Hardware Compatibility:** USB/Bluetooth HID barcode scanners, `58mm` / `80mm` thermal receipt printers, `A4` / `A5` office printers
- **Optional Self-Hosted Stack:** Docker Engine 24+, Docker Compose v2, PostgreSQL 16

## 2. Installation & Environment Configuration

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (see `.env.example`):
   - `PORT` (default `3000`)
   - `APP_URL` (public base URL)
   - `LICENSE_SIGNING_SECRET` (32+ byte HMAC key for issuing and validating commercial license keys)
   - `DATABASE_URL` (when running PostgreSQL via Docker Compose / Prisma)
3. Start development mode:
   ```bash
   npm run dev
   ```
4. Build and launch production server:
   ```bash
   npm run build
   npm run start
   ```

## 3. Database Architecture

- **Cloud Operational Store:** Firebase Firestore with tenant-scoped subcollections (`/tenants/{tenantId}/*`) protected by `firestore.rules`, enforcing verified authentication, role-based permissions, exact field validation, and append-only ledgers (`inventoryMovements`, `priceHistory`, `auditLogs`).
- **PostgreSQL / Prisma Reference Schema:** Full relational schema (`prisma/schema.prisma`) and initial SQL DDL (`prisma/migrations/0001_init/migration.sql`) are included for enterprise SQL deployments and Docker Compose (`docker compose up --build -d`).

## 4. Multi-Tenant & Branch Administration

- **Company Onboarding:** Each organization launches an isolated tenant with its own primary currency (`OMR`, `DZD`, `USD`, or `THB`), tax defaults, main branch, warehouse, and POS register.
- **Company Switching:** Authorized multi-company owners can switch between company workspaces from the header selector or create additional tenants inside **Settings & About**.
- **Branches, Warehouses & Registers:** Manage storefronts, regional warehouses, and cash drawer registers under **Branches & Staff**.

## 5. Role-Based Access Control (RBAC)

Ten configurable roles govern access across company, branch, warehouse, and action levels:
1. `super_admin` (Super Administrator)
2. `company_owner` (Company Owner)
3. `general_manager` (General Manager)
4. `branch_manager` (Branch Manager)
5. `cashier` (Cashier)
6. `inventory_manager` (Inventory Manager)
7. `accountant` (Accountant)
8. `sales_manager` (Sales Manager)
9. `auditor` (Auditor)
10. `custom` (Custom Role)

Employee salary figures (`employees.view_salary`) remain masked (`Restricted`) unless explicitly authorized.

## 6. POS Terminal User Manual

- **Keyboard Shortcuts:** `F2` focuses barcode/SKU search, `F4` places cart on hold, `F8` opens payment modal, `Esc` dismisses dialogs.
- **Register Shift Flow:** Click **Open Register** with counted opening cash; record **Cash In / Out** adjustments during the shift; run **Close Register** at shift end to compute expected drawer cash and variance.
- **Checkout & Split Payments:** Combine `Cash`, `Card`, `Bank Transfer`, and `Store Credit` on a single invoice, or process partial credit sales attached to a customer account.
- **Returns & Cancellations:** Open **Sales & Refunds** to issue partial/full item returns (restocking warehouse inventory automatically) or cancel invoices when permitted.
- **Thermal & Sheet Printing:** Print `58mm`, `80mm`, `A5`, or `A4` invoices containing verification QR codes, tax breakdowns, and custom headers/footers configured in **Invoice Designer**.

## 7. Inventory, Purchasing & Expenses

- **Product Types:** `simple`, `variable`, `composite`, `bundle`, `service`, and `weighted` (`kg`/unit). All price edits record an immutable entry in `priceHistory`.
- **Stock Ledger:** Adjustments, inter-warehouse transfers, stock counts, sales deductions, PO receipts, and returns execute inside atomic database transactions.
- **Negative Stock Policy:** Toggle **Allow negative inventory on checkout** in **Settings & About**.
- **Purchasing & Expenses:** Create Purchase Orders and receive partial or full quantities directly into target warehouses; submit operating expenses for manager/accountant approval.

## 8. Import, Export, Backups & Disaster Recovery

- **Excel/CSV Import Wizard:** Download official `.xlsx` templates (`Products`, `Customers`, `Suppliers`, `Opening Stock`), preview parsed rows, and commit validated records.
- **Backups:** Generate SHA-256 checksummed JSON snapshots of all tenant collections in **Backups & Audit** and retain offline archives per company retention policy.
- **Audit Log:** Every sensitive operation (tenant creation, price updates, register shifts, refunds, invoice cancellations, expense approvals, RBAC edits, backups) is immutably logged.

## 9. REST API & Commercial Licensing

- `GET /api/health` — Operational health metadata
- `GET /api/currencies/rates` — Supported currencies (`OMR` 3dp, `DZD`/`USD`/`THB` 2dp) and decimal conversions
- `GET /api/docs/openapi.json` — OpenAPI 3.0.3 specification
- `POST /api/license/verify` — Server-side HMAC-SHA256 license verification (Bearer token required)
- `POST /api/license/issue-trial` — Issue signed tenant license key (Bearer token required)
- `GET /api/import/template/:type` — Download Excel `.xlsx` import template
- `POST /api/import/parse` — Validate and parse `.xlsx`/`.xls`/`.csv` spreadsheets (Bearer token required)

## 10. Troubleshooting

- **Permission Denied:** Confirm the user's `role`, `permissions`, `branchIds`, and verified email status under **Branches & Staff**.
- **Insufficient Stock Error:** Either receive/adjust stock in **Inventory** or enable **Allow negative inventory on checkout** if backorders are permitted.
- **Decimal Formatting Issues:** Verify **Primary Currency** and separator settings under **Settings & About** (`OMR` always enforces 3 decimal places).
