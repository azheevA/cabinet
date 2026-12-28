# Persistent Procurement Workspace — stage 2F-A

**Status:** implementation prepared locally on top of `d2b365d`; awaiting user application and full local CI.

## Scope

Stage 2F-A introduces a separate authenticated workspace at `/procurement`. The public `/` page and its order `853933` remain a training/demo experience backed by local React state and demo fixtures. The persistent workspace does not import, mutate or expose those fixtures.

The workspace currently supports:

- listing non-demo source Orders already ingested into the active Organization;
- creating a new ProcurementRequest cycle from a tenant-owned source Order;
- server-side snapshots of all source OrderItems into ProcurementRequestItems;
- tenant supplier listing and supplier creation;
- creating SupplierOffers and append-only OfferRevisions;
- creating and removing ProcurementAllocations;
- listing generated SupplierPurchaseOrders;
- invoking atomic/idempotent purchase-order generation;
- recording a supplier reference once and transitioning PO status through the protected API.

Receipts, receipt items, discrepancies and fulfillment review remain persistent API capabilities from 2E-D, but their UI is deferred to stage 2F-B.

## Routes introduced in 2F-A

| Method / route | Capability | Purpose |
|---|---|---|
| `GET /api/procurement/orders` | `view_procurement` | List non-demo source Orders for the active tenant, along with item count and the latest cycle summary in any status. |
| `POST /api/procurement/requests` | `create_procurement_requests` | Create the next cycle for an Order in the active tenant. The client supplies `orderId` and, only when repeating a previously closed cycle, explicit `confirmRepeat: true`; source item values are read and snapshotted by the server. |
| `GET /procurement` | Authenticated page + `view_procurement` | Render the persistent workspace; anonymous users are redirected to `/login`, users without an active organization to `/account`. |

`create_procurement_requests` is granted to OWNER, ADMIN, PROCUREMENT_MANAGER and BUYER. VIEWER remains read-only. This capability is deliberately distinct from `manage_suppliers`, `manage_offers` and `manage_purchase_orders`.

## Cycle creation invariants

- Tenant scope is derived only from the verified session's active membership.
- The body allowlist accepts `orderId` and the optional boolean `confirmRepeat`; it rejects any tenant or actor override.
- The source Order must belong to the active tenant. Foreign or absent Orders return 404.
- The source Order is locked `FOR UPDATE` inside the same transaction that checks active cycles, increments `cycleNumber`, creates the ProcurementRequest and copies item snapshots.
- At most one DRAFT/IN_PROGRESS cycle may exist for an Order. A second attempt returns 409.
- A later cycle after COMPLETED or CANCELLED requires explicit `confirmRepeat: true`; the UI also asks the user to confirm that a new snapshot of all current source-order positions is intended. The next cycle number is derived from the tenant/order-scoped maximum. This prevents an old cycle from silently appearing as if the source order had never been procured.
- Snapshot values (`sourceOrderItemId`, position, client name, quantity, unit) are read from PostgreSQL; they are never accepted from the client.
- Audit actor and tenant are taken from the authenticated server context and recorded in the same transaction.
- Commercial writes remain prohibited for `Organization.isDemo = true`.

## Source-order boundary — important

2F-A does **not** create or import source Orders. An upstream order ingestion process (ERP integration or a separately reviewed intake workflow) must first create an `Order` and its `OrderItem` rows with the correct `organizationId`. The current bootstrap organization `nova` has no source Orders, so its workspace is expected to show an empty state until upstream data is supplied.

The public demo order `853933` belongs to the demo context and is intentionally excluded from `/api/procurement/orders`. Do not copy the demo Order, its OrderItems, `demo-offers.ts` suppliers or offer fixtures into a commercial Organization. There is no automatic demo backfill in this stage.

## UI and authorization

- `/` continues to render the original public demo workspace.
- `/procurement` is a separate force-dynamic server page and checks the active server session and `view_procurement` before rendering.
- The top-bar navigation exposes the Procurement link only when the session reports `view_procurement`.
- UI forms are hidden or disabled according to the session role's capabilities, but all authorization is enforced again by the API.
- All persistent queries use same-origin fetch with `cache: no-store`; React Query keys are scoped by active `organizationId` so a tenant switch cannot reuse cached results from another Organization; 401 responses produce a session-expired message.
- The workspace displays the active Organization and role and clearly labels its data as organization-owned persistent data.

## Data flow

1. An upstream system ingests source Order + OrderItems into a non-demo Organization.
2. An authorized user selects an Order and starts a ProcurementRequest cycle.
3. The server snapshots OrderItems; the UI then reads the resulting cycle, suppliers and existing offers.
4. Authorized users create suppliers/offers/revisions and allocations using the 2E-D protected APIs.
5. Once all positions are fully allocated and compatible, a user with `manage_purchase_orders` invokes the atomic PO generator.
6. Purchase Orders are listed and can be moved through the existing protected status endpoint; supplier references can be recorded once.

## Validation plan

After applying the patch on the user's Windows development machine:

```powershell
bun run ci
```

The expected CI includes Prisma generation, typecheck, lint, unit tests, local PostgreSQL integration tests, Playwright E2E and Next production build. The PostgreSQL integration suite runs only when `DATABASE_URL` matches `localhost/127.0.0.1:5734/buyer_cabinet`; it must not run against Neon.

Manual checks after CI:

1. Anonymous `GET /procurement` navigation redirects to `/login`.
2. An authenticated member with an active Organization sees `/procurement` and the correct organization/role.
3. A VIEWER cannot create a cycle; a BUYER can create a cycle but cannot create suppliers/offers or generate POs.
4. The source-order list contains only non-demo Orders belonging to the active tenant.
5. Creating a cycle snapshots DB OrderItems and increments the cycle number; a second open cycle is rejected. Repeating a closed cycle requires a confirmation prompt and `confirmRepeat: true`.
6. The public `/` demo still behaves as before and does not write its training fixtures into PostgreSQL.

No Prisma schema or migration changes are part of 2F-A. Do not run `bun run db:deploy`. Do not change Neon, Vercel Preview or Production in this stage.
