# Procurement receipts and discrepancies — stage 2F-B

**Status:** implementation prepared on top of feature commit `cb24ca5`; awaiting user-side full CI and manual review. No Prisma schema or migration changes.

## Scope

Stage 2F-B adds receipt and discrepancy workflows to the protected `/procurement` workspace. Controls are embedded in each supplier purchase-order card and use only the authenticated tenant's 2E-D API routes. The public demo at `/` remains unchanged.

Included workflows:

- list receipts and their line snapshots for a supplier purchase order;
- create an idempotent DRAFT receipt, capturing supplier document reference, local received date/time, note and per-line received/accepted/rejected quantities;
- edit draft metadata and receipt line quantities/condition notes; add or remove draft lines;
- record SHORTAGE, DAMAGE, QUALITY, WRONG_ITEM and OTHER discrepancies while a receipt is DRAFT; remove an incorrect draft discrepancy with a separate security-audit record;
- validate reconciliation before posting, then let the existing PostgreSQL `post_supplier_receipt` function remain the final authority;
- void a DRAFT receipt with a required reason; posted receipts and their line/discrepancy facts remain immutable;
- resolve or waive an OPEN discrepancy only after its receipt has been posted, with a required resolution note;
- display posted fulfillment quantities per PO line and purchase-order event history to roles with `view_audit_log`.

## Business rules and concurrency

- Only `ACKNOWLEDGED` and `PARTIALLY_FULFILLED` purchase orders may receive new receipt lines. The API enforces this independently of UI visibility.
- `expectedQuantity` is snapshotted by the server as the quantity still outstanding after previous POSTED receipts. The client cannot provide this field.
- A PO line may be reserved by at most one active DRAFT receipt at a time. The purchase-order row is locked before checking existing draft reservations and outstanding posted quantities, serializing receipt creation/addition with posting and voiding. A second draft that tries to include the same PO line gets `409 RECEIPT_LINE_RESERVED_BY_DRAFT`. Posting or voiding releases the reservation. Different PO lines can be present in different drafts.
- Replaying the same organization-scoped idempotency key for the same PO returns the original receipt even after it has been posted; the API rechecks the key after obtaining the PO row lock so concurrent identical requests converge on one receipt. Reusing the key for another PO returns `409`.
- Accepted + rejected must equal received. A shortage discrepancy must exactly equal expected − received; DAMAGE cannot exceed rejected quantity; other discrepancy quantities cannot exceed received quantity. The server-side client helper gives early feedback, while the PostgreSQL function enforces final reconciliation.
- `DRAFT` discrepancies may be corrected by deleting the discrepancy; this action is retained in `SecurityAuditEvent`. Once receipt is POSTED, the discrepancy cannot be deleted or have its reported facts changed; it can only transition once to `RESOLVED` or `WAIVED`.
- Fulfillment is calculated only from POSTED receipts. DRAFT and VOIDED receipts do not count.
- `manage_receipts` is required for all receipt/discrepancy mutations. `view_procurement` is sufficient for read-only receipt history; purchase-order event history additionally requires `view_audit_log`.

## Data and isolation

- Every route continues to derive `organizationId` and actor identity from the server-verified session. The client does not select a tenant.
- No demo order, demo supplier, demo offer or fixture is copied to a commercial organization.
- The bootstrap organization may have no source orders or supplier purchase orders; in that state the UI continues to show empty states.
- This stage adds no database tables, columns, enum values, indexes, triggers or SQL functions. It reuses the existing 2E-B receipt lifecycle and 2E-D protected API boundary.

## Local verification

The package adds a local PostgreSQL integration test for concurrent idempotent receipt creation, successive partial receipts, remaining-quantity snapshots, draft reservation conflicts, add/remove/update of draft receipt lines, idempotent replay after posting, voiding, discrepancy deletion while DRAFT, posting reconciliation, discrepancy resolution, PO fulfillment, terminal PO receive rejection and actor-bound event history. It runs only when `DATABASE_URL` exactly targets `localhost` / `127.0.0.1`, port `5734`, database `buyer_cabinet`. Do not point integration tests at Neon, Preview or Production.

Run `bun run ci` after applying the patch. No `db:deploy`, `db:migrate` or seed command is required.
