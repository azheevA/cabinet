# Procurement API authorization boundary — stage 2E-D

**Status:** implementation prepared against feature commit `b588289`; automated route-level coverage has been added. User-side full CI and PostgreSQL execution remain pending.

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

No unauthenticated procurement routes are added. The public demo order remains read-only and is not a procurement tenant context.

## Role expectations

- `OWNER`: all capabilities.
- `ADMIN`: operational and member-management capabilities, but not `manage_organization`.
- `PROCUREMENT_MANAGER`: manage suppliers/offers/allocations/purchase orders/receipts and view audit; no member or organization administration.
- `BUYER`: view orders/procurement and create/remove allocations; cannot manage suppliers, offers, purchase orders or receipts.
- `VIEWER`: read-only orders/procurement.

## Important implementation boundaries

- No schema migration is introduced by this API layer.
- The PostgreSQL triggers/functions remain authoritative for allocation limits, immutable offer revisions, purchase-order state, receipt posting/voiding and discrepancy reconciliation. Offer revision numbering is serialized on the offer row; offer withdrawal takes the same row lock used by allocation validation.
- Supplier and offer deletion are intentionally not exposed; historical references use `ON DELETE RESTRICT`.
- There is no API to create procurement cycles yet; cycle creation semantics/backfill require a separate domain decision.
- This implementation does not wire the React Procurement Workspace to these endpoints. That remains stage 2F, after this API boundary and its tests are accepted.
- Unit coverage checks the role matrix, stale membership/session revalidation, demo write restrictions and payload tenant-field rejection. The local PostgreSQL integration suite exercises tenant query override, foreign-resource IDOR, BUYER supplier/offer write denial, unauthenticated access and revoked-session rejection. The suite runs only when `DATABASE_URL` matches `localhost/127.0.0.1:5734/buyer_cabinet`. User-side full CI must pass before this stage is considered complete. No schema change, remote database or migration command is part of this package.
