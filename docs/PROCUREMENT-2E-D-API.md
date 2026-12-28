# Procurement API authorization boundary — stage 2E-D

**Status:** completed and published in feature commit `d2b365d` (`Add protected procurement APIs`). User-confirmed local CI: 140 unit + 37 integration + 15 E2E = **192/192**; Prisma generate, TypeScript, ESLint and Next.js production build passed.

## Security contract

Every route under `/api/procurement/*` resolves an authenticated context from the server-side session cookie and requires the capability listed below. The organization id is taken only from `context.activeMembership.organizationId`. Request query strings and JSON bodies cannot select the tenant. Mutation bodies reject tenant or actor fields (`organizationId`, `orgId`, `tenantId`, `userId`, `actorUserId`, `actorReference`, etc.) and unknown fields.

All unsafe HTTP methods validate the request Origin. Every mutation opens a database transaction, obtains a shared lock on the active Organization row, revalidates and share-locks the exact `AuthSession` and active `User`, re-reads the actor's membership and role, verifies the capability again, and (for commercial writes) rejects `Organization.isDemo`. Membership suspension/role changes acquire an exclusive lock on the same Organization row; session revocation and organization switching update the locked session row. This prevents a mutation that started with stale authorization from committing after access was revoked or the active tenant changed. Shared locks allow independent procurement mutations to proceed concurrently.

Every successful mutation writes `SecurityAuditEvent` in the same transaction. `actorUserId` comes from the authenticated session and `organizationId` comes from the active membership. Purchase-order lifecycle SQL functions receive the authenticated user id as the database event `actorReference`; receipt/discrepancy event triggers additionally receive a transaction-local reason and correlation id. Clients cannot supply actor references or tenant context.

All reads use explicit `organizationId` filters. Resource lookups by id use both resource id and session tenant; a foreign-tenant id is returned as not found. Responses are `Cache-Control: no-store`. Known Prisma uniqueness/FK/serialization and PostgreSQL business-constraint failures are mapped to a generic 409 response without leaking SQL or driver details; missing-record errors map to 404. BIGINT purchase-order totals are serialized as decimal strings.

## Route surface

| Resource | Method / route | Required capability | Notes |
|---|---|---|---|
| Suppliers | `GET /api/procurement/suppliers` | `view_procurement` | Tenant-filtered list; bounded limit and optional name search. |
| Suppliers | `POST /api/procurement/suppliers` | `manage_suppliers` | Create supplier under session tenant. |
| Supplier | `GET /api/procurement/suppliers/:supplierId` | `view_procurement` | Tenant-scoped lookup. |
| Supplier | `PATCH /api/procurement/suppliers/:supplierId` | `manage_suppliers` | Update contact/identity data; no delete endpoint because commercial history uses RESTRICT relations. |
| Source orders | `GET /api/procurement/orders` | `view_procurement` | Lists non-demo source Orders in the active tenant. |
| Order import | `GET /api/procurement/orders/import/template` | `import_source_orders` | Downloads the CSV template; no database write. |
| Order import | `POST /api/procurement/orders/import/preview` | `import_source_orders` | Server-side validation and duplicate/conflict classification; read-only. |
| Order import | `POST /api/procurement/orders/import` | `import_source_orders` | Atomic tenant-scoped import of new Orders, Payers and OrderItems; exact replays are skipped and changed payloads conflict. |
| Requests | `GET /api/procurement/requests` | `view_procurement` | Tenant-filtered cycle list. |
| Request | `GET /api/procurement/requests/:requestId` | `view_procurement` | Tenant-scoped request, items, offers, latest revisions and allocations. |
| Offers | `GET /api/procurement/offers` | `view_procurement` | Optional request-item filter. |
| Offers | `POST /api/procurement/offers` | `manage_offers` | Creates offer plus revision 1 atomically. |
| Offer | `GET /api/procurement/offers/:offerId` | `view_procurement` | Tenant-scoped lookup. |
| Offer | `PATCH /api/procurement/offers/:offerId` | `manage_offers` | Only supports withdrawal; database guard rejects withdrawal while allocated. |
| Revisions | `POST /api/procurement/offers/:offerId/revisions` | `manage_offers` | Revision number is allocated server-side; revisions are append-only. |
| Allocations | `GET /api/procurement/allocations` | `view_procurement` | Optional request filter. |
| Allocations | `POST /api/procurement/allocations` | `allocate_procurement` | Tenant-owned offer/revision required; database trigger remains the concurrency authority. |
| Allocation | `DELETE /api/procurement/allocations/:allocationId` | `allocate_procurement` | Tenant-scoped delete; RESTRICT prevents removal after PO generation. |
| Purchase orders | `GET /api/procurement/purchase-orders` | `view_procurement` | Tenant-filtered list; BIGINT amounts are strings. |
| Purchase order | `GET /api/procurement/purchase-orders/:purchaseOrderId` | `view_procurement` | Tenant-scoped detail, immutable line snapshots and receipts. |
| Purchase orders | `POST /api/procurement/purchase-orders/generate` | `manage_purchase_orders` | Calls existing atomic/idempotent PostgreSQL generator; actor is session-bound. |
| Purchase order | `POST /api/procurement/purchase-orders/:purchaseOrderId/status` | `manage_purchase_orders` | Delegates state transition validation to `transition_supplier_purchase_order`; clients cannot set derived fulfillment states. |
| Purchase order | `PATCH /api/procurement/purchase-orders/:purchaseOrderId` | `manage_purchase_orders` | Records supplier reference once; commercial snapshot fields remain immutable. |
| PO events | `GET /api/procurement/purchase-orders/:purchaseOrderId/events` | `view_audit_log` | Append-only event history; tenant and PO ownership verified first. |
| Receipts | `GET /api/procurement/purchase-orders/:purchaseOrderId/receipts` | `view_procurement` | Tenant-scoped receipt and line history. |
| Receipts | `POST /api/procurement/purchase-orders/:purchaseOrderId/receipts` | `manage_receipts` | Creates a draft through idempotent SQL function and snapshots expected quantities from PO lines. |
| Receipt | `GET /api/procurement/receipts/:receiptId` | `view_procurement` | Tenant-scoped detail. |
| Receipt | `PATCH /api/procurement/receipts/:receiptId` | `manage_receipts` | Draft metadata only. |
| Receipt lines | `POST /api/procurement/receipts/:receiptId/items` | `manage_receipts` | Adds line only to draft; expected quantity is server-derived. |
| Receipt line | `PATCH /api/procurement/receipts/:receiptId/items/:receiptItemId` | `manage_receipts` | Draft-only quantity/note update with balance validation. |
| Receipt line | `DELETE /api/procurement/receipts/:receiptId/items/:receiptItemId` | `manage_receipts` | Draft-only delete. |
| Receipt | `POST /api/procurement/receipts/:receiptId/post` | `manage_receipts` | Delegates all reconciliation and fulfillment invariants to SQL function. |
| Receipt | `POST /api/procurement/receipts/:receiptId/void` | `manage_receipts` | Requires reason; delegates state and event creation to SQL function. |
| Discrepancies | `GET /api/procurement/discrepancies` | `view_procurement` | Tenant-filtered list. |
| Discrepancies | `GET /api/procurement/receipts/:receiptId/discrepancies` | `view_procurement` | Receipt ownership verified first. |
| Discrepancies | `POST /api/procurement/receipts/:receiptId/discrepancies` | `manage_receipts` | Can only be recorded on draft receipts; database trigger creates the PO event. |
| Discrepancy | `PATCH /api/procurement/discrepancies/:discrepancyId` | `manage_receipts` | One-time resolve/waive transition; DB trigger owns immutable history. |
| Discrepancy | `DELETE /api/procurement/discrepancies/:discrepancyId` | `manage_receipts` | Removes an incorrectly entered discrepancy only while the parent receipt is still DRAFT; records a security audit event. Posted discrepancy facts are never deleted. |

No unauthenticated procurement routes are added. The public demo order remains read-only and is not a procurement tenant context.

## Role expectations

- `OWNER`: all capabilities.
- `ADMIN`: operational and member-management capabilities, but not `manage_organization`.
- `PROCUREMENT_MANAGER`: manage suppliers/offers/allocations/purchase orders/receipts, import source Orders and view audit; no member or organization administration. Stage 2F-A grants `create_procurement_requests`; stage 2F-C adds `import_source_orders`.
- `BUYER`: view orders/procurement and create/remove allocations; cannot import source orders or manage suppliers, offers, purchase orders or receipts. Stage 2F-A additionally grants `create_procurement_requests`.
- `VIEWER`: read-only orders/procurement.

## Important implementation boundaries

- No schema migration is introduced by this API layer.
- The PostgreSQL triggers/functions remain authoritative for allocation limits, immutable offer revisions, purchase-order state, receipt posting/voiding and discrepancy reconciliation. Offer revision numbering is serialized on the offer row; offer withdrawal takes the same row lock used by allocation validation.
- Supplier and offer deletion are intentionally not exposed; historical references use `ON DELETE RESTRICT`.
- Procurement-cycle creation is intentionally outside the original 2E-D route surface. Stage 2F-A adds `POST /api/procurement/requests`, which creates a tenant-owned cycle from server-read OrderItems and requires explicit confirmation when the source order already has a previous closed cycle.
- The public demo Procurement Workspace is not wired to these endpoints. Stage 2F-A introduces a separate authenticated `/procurement` page; the public `/` demo remains isolated. Stage 2F-B embeds receipt/discrepancy lifecycle controls inside each supplier purchase-order card. Stage 2F-C adds manual CSV/XLSX source-order import; the contract and limits are documented in `docs/PROCUREMENT-2F-C-UPSTREAM-ORDER-IMPORT.md`.
- Unit coverage checks the role matrix, stale membership/session revalidation, demo write restrictions and payload tenant-field rejection. The local PostgreSQL integration suite exercises tenant query override, foreign-resource IDOR, BUYER supplier/offer write denial, unauthenticated access and revoked-session rejection. The suite runs only when `DATABASE_URL` matches `localhost/127.0.0.1:5734/buyer_cabinet`. The original 2E-D package was accepted after user-side full CI 192/192. No schema change, remote database or migration command was part of this package.
