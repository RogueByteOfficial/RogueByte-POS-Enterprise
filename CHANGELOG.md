# Changelog — RogueByte POS

All notable releases of **RogueByte POS** by **Roguebyte sido** are documented in this file.

## [1.0.0] — 2026-11-27

### Added
- Multi-tenant workspace provisioning with strict tenant isolation (`firestore.rules` + PostgreSQL Prisma schema).
- 10-role granular RBAC permission matrix with branch/warehouse scoping and restricted salary visibility.
- Full-speed POS Terminal with barcode search, keyboard shortcuts (`F2`, `F4`, `F8`, `Esc`), hold/resume carts, split/partial payments (`cash`, `card`, `bank_transfer`, `store_credit`), cash register shift open/in/out/close, returns/refunds, and invoice cancellation.
- Printable thermal (`58mm`, `80mm`) and sheet (`A4`, `A5`) invoices with embedded QR verification codes and customizable Invoice & Receipt Designer.
- Product catalog management supporting `simple`, `variable`, `composite`, `bundle`, `service`, and `weighted` items with immutable price history and SKU QR generation.
- Real-time multi-warehouse inventory engine with stock adjustments, inter-warehouse transfers, stock counts, negative stock policy control, and append-only ledger tracking.
- Purchasing (purchase orders with partial/full receiving), Operating Expenses with approval workflow, Customers (loyalty points & credit limits), Suppliers, and Reporting exports (Excel/CSV).
- Guided Excel/CSV Import & Export Wizard and SHA-256 backup snapshots with full operational audit logs.
- Exact decimal currency formatting and conversion for **OMR** (3 decimals), **DZD** (2 decimals), **USD** (2 decimals), and **THB** (2 decimals).
- Trilingual interface and documentation in **English (`en`)**, **Arabic (`ar` RTL)**, and **Thai (`th`)**, plus Light and Dark themes.
- Express backend API with OpenAPI spec, HMAC-SHA256 commercial license verification, Excel parsing, Dockerfile, Docker Compose, and GitHub Actions CI.

Copyright © 2026 Roguebyte sido. All rights reserved.
