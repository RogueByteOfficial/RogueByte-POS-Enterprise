# RogueByte POS

Enterprise-grade, multi-tenant **Point of Sale (POS)** and commercial retail operations platform built for supermarkets, grocery stores, restaurants, cafés, pharmacies, clothing and electronics stores, and multi-branch warehouses.

- **Product Name:** RogueByte POS
- **Developer / Brand:** Roguebyte sido
- **Official Website:** https://roguebyte.online
- **GitHub:** https://github.com/RogueByteOfficial
- **Support / Donations:** https://ko-fi.com/roguebyte

---

## Core Capabilities

- **Enterprise Multi-Tenancy:** Strict company isolation across workspaces, branches, warehouses, POS registers, employees, customers, suppliers, inventory ledgers, and settings.
- **10-Role Configurable RBAC:** Super Administrator, Company Owner, General Manager, Branch Manager, Cashier, Inventory Manager, Accountant, Sales Manager, Auditor, and Custom Role with granular action permissions and restricted salary visibility.
- **High-Speed POS Terminal:** Touch and keyboard-optimized checkout (`F2` focus scan, `F4` hold, `F8` pay, `Esc` close modals), barcode lookup, weighted & service items, item/order discounts, split & partial payments (`cash`, `card`, `bank_transfer`, `store_credit`), held carts, returns/refunds, invoice cancellation, and cash register shift reconciliation.
- **Exact Decimal Financial Engine:** Powered by `decimal.js` (`ROUND_HALF_UP`) with native support for **OMR** (3 decimal places), **DZD** (2 decimal places), **USD** (2 decimal places), and **THB** (2 decimal places).
- **Inventory & Warehouse Ledger:** Real-time stock balances per warehouse, stock adjustments, inter-warehouse transfers, stock counts, low-stock alerts, configurable negative-stock policy, and an append-only `inventoryMovements` ledger.
- **Purchasing & Expenses:** Purchase orders with partial/full warehouse receiving and operating expense tracking with manager/accountant approval workflows.
- **Thermal & Sheet Printing:** Custom Invoice & Receipt Designer supporting `58mm`, `80mm`, `A5`, and `A4` layouts with QR code invoice verification.
- **Excel/CSV Import & Export + SHA-256 Backups:** Guided bulk import wizard with downloadable `.xlsx` templates, reporting exports, SHA-256 workspace snapshots, and immutable audit trails.
- **Trilingual & Dual-Theme:** Full UI and documentation in **English (`en`)**, **Arabic (`ar` RTL)**, and **Thai (`th`)**, with seamless Light and Dark mode switching.

## Architecture Overview

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Decimal.js, SheetJS (`xlsx`), QRCode.
- **Backend:** Node.js + Express (`server.ts`) providing Bearer-authenticated REST endpoints (`/api/health`, `/api/currencies/rates`, `/api/docs/openapi.json`, `/api/license/verify`, `/api/license/issue-trial`, `/api/import/template/:type`, `/api/import/parse`).
- **Live Cloud Persistence & Security:** Firebase Authentication & Firestore with strict tenant-isolated `firestore.rules` and verified-account enforcement.
- **PostgreSQL / Prisma & Containerization:** Normalized PostgreSQL schema (`prisma/schema.prisma`), initial SQL migration (`prisma/migrations/0001_init/migration.sql`), `Dockerfile`, `docker-compose.yml`, and GitHub Actions CI (`.github/workflows/ci.yml`).

## Quick Start

```bash
npm install
npm run dev
```

Verify types, security rules, tests, and production bundle:

```bash
npm run lint
npx eslint -c eslint.rules.config.mjs firestore.rules
npm test
npm run build
```

Run via Docker Compose (Node.js app + PostgreSQL 16):

```bash
docker compose up --build -d
```

## Documentation

- [English Documentation](./docs/en/README.md)
- [التوثيق العربي (Arabic Documentation)](./docs/ar/README.md)
- [คู่มือภาษาไทย (Thai Documentation)](./docs/th/README.md)

## License

Proprietary Commercial Software — see [LICENSE](./LICENSE).  
Copyright © 2026 Roguebyte sido. All rights reserved.
