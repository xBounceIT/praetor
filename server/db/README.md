# Database initialization

Databases initialized with the published v0.14.0 baseline upgrade automatically on startup.
The same path supports installations that already applied asset type scoping and client
classifications. Keep a verified backup of the database, uploads and secrets together.
Never clear the ledger. An unrelated migration history is rejected.

## Interface density (0024)

Drain writers and verify a backup of the existing database, configuration and uploads.
Start one updated backend with demo seeding disabled. Startup adds a constrained
settings column with a constant `auto` default, taking an exclusive table lock
during the change. Existing settings including legacy compact_view remain intact.
Only the preference (`auto`, `standard` or `compact`) is stored. Each signed-in
window resolves Auto locally. Resizing never updates the account.
Verify readiness through 0024, health, saved preferences and grants before adding
replicas and serving the new UI. Old clients can omit density in partial updates.
Older servers reject the new ledger. Before writes resume, restore the verified
backup with its matching image to roll back. After writes resume, roll forward.
Never remove a ledger entry or reseed an installation.

## Personal table defaults (0017)

Drain writers and take a consistent backup with the previous image, configuration,
uploads and secrets. Keep demo seeding disabled. Start one new backend first.
The startup migration creates an empty preference table and indexes, taking brief
foreign key locks on users and saved views. No backfill, reseed or grant change is
needed. Verify the ledger through 0017, `bun run db:ready`, health and the existing
views and shares before starting the remaining replicas and updating clients.
Older clients ignore the optional list marker. Avoid mixed backend versions because
older share handlers do not clean up preferences.

The prior backend rejects the new ledger. Before writes resume, restore the verified
pre-upgrade backup and matching image together. After writes resume, roll forward
with a compatible fix to retain new data. Never remove migration ledger entries.

## Imported inventory history (0016)

1. Drain old replicas, imports, background writers and long transactions. Keep demo
   seeding disabled. Record the previous image digest and take a consistent backup
   of PostgreSQL, uploads, configuration and secrets. Verify that the backup restores
   in isolation with that image and that readiness and sample records match.
2. Start one new backend against the existing database. Startup applies pending
   migrations in order under the migration lock, including supplier details (0014)
   and document line positions (0015) where needed. Allow for locks on those tables
   on older installations. Migration 0016 creates the empty `asset_archive` table
   and indexes. It performs no backfill and leaves live inventory, users, grants
   and movement history unchanged. No manual SQL or reseeding is required.
3. Before reopening traffic, check `bun run db:ready` in `server/`, the ledger
   through 0016 and `GET /api/health`. Verify supplier details, offer and order
   line order, existing assignments and counts, and archive access with authorized
   and restricted accounts. Start remaining replicas on the same image, deploy
   the matching UI and refresh tabs. Existing clients can still use live inventory
   endpoints. Enable archive imports only after these checks.

There is no mixed-backend compatibility window after 0016. The previous image rejects
the newer ledger on startup. If migration or readiness fails, keep traffic drained,
correct the cause and retry the new image. Never edit the ledger. Before writes
resume, rollback requires restoring the verified pre-upgrade database and matching
uploads, configuration and secrets together with the previous image. Check readiness,
health and records again before reopening traffic. Once writes resume, keep the
upgraded database and roll forward with a compatible fixed image to preserve new
imports and other changes.

## Customer sale basis (0013)

Back up the database, uploads and secrets with the matching image. Drain writers
and long transactions. Startup appends a nullable JSONB column to each of the
three customer line tables under short exclusive locks. There is no backfill.
Existing revisions and prices stay intact. The optional `saleBasis` records either
the target MOL or the exact negotiated sale price in the original rate unit.
Retain line IDs and this field in API edits. A unit-only change reprices the line,
while an explicit new price can replace the prior basis.

Verify readiness and the appended ledger entry before resuming writes. Deploy
the matching editor and refresh open tabs. Test both directions after reopening,
including a manual rate and a package. Before writes resume, restore the verified
backup together with its previous image if rollback is necessary. After writes
resume, roll forward to preserve newly negotiated rates.

## Hourly and daily catalog costs (0012)

Verify a backup of the database, uploads and secrets with the matching image. Drain
writers and long transactions before starting the new backend. The automatic migration
widens the type and category checks and adds nullable cost metadata to quote, offer and
order lines. PostgreSQL takes exclusive locks and checks the two catalog tables. There
is no historical backfill or commercial table rewrite. A missing original unit preserves
the existing version 1 or 2 pricing contract, including in archived JSON snapshots.

Wait for readiness before routing traffic. Deploy the matching UI and refresh open
tabs together. Older editors cannot display conversions. API clients should retain
line IDs and submit the original base cost, with a separate optional unit override.
Check both directions and the restored original rates after reopening a document.
Before writes resume, restore the verified backup with the previous image if rollback
is necessary. The previous runner rejects the new ledger. After writes resume,
roll forward to preserve new daily rates and subsequent changes.

## Package links, internal notes and codes (0010–0011)

Verify a restorable backup of the database, uploads and secrets with the previous image.
Drain writers and long transactions before starting the new backend. Startup adds nullable
`notes` (0010) and `package_code` (0011) to `product_packages` under the migration lock.
0011 builds a case-sensitive unique index on the code while holding the table lock.
Allow time for an index scan of this catalog before reopening traffic. No backfill or
reseeding is needed. Existing packages can share NULL codes. Existing notes, grants, package
items and document snapshots stay unchanged. A failed migration or readiness probe prevents
listening. Correct the cause and restart the same image.

The existing composite primary key allows sharing a product across packages. Keep the
legacy quantity column to preserve stored values. Retained links keep those values through
edits and reordering in the new editor. New v2 links store 1 to satisfy the original constraint.
V2 catalog reads and new document insertions ignore the column. Existing document lines and snapshots
continue to use their own quantities, durations and prices.

Check `db:ready`, health and the package list before serving traffic. Deploy the matching
UI and refresh existing tabs to use the new editor. During the transition release,
`/api/product-packages` still accepts and returns the original items with quantities.
Legacy updates preserve the stored code and notes. Move REST and MCP callers to
`/api/v2/product-packages` before retiring the original endpoint in a later release.
V2 expects a unique `packageCode` on POST and only `productId` per item. Invalid or missing
codes on v2 POST and quantity-bearing v2 items return HTTP 400. Omit the code on PUT
to keep the stored value, even for legacy entries without a code. A duplicate returns 409.
Verify code and note persistence and compare a saved document’s totals before and after upgrade.
The previous backend rejects the newer ledger on startup.
Before writes resume, restore the verified matching backup and image together if necessary.
After writes resume, roll forward to preserve edits.

## Customer unit price precision (0009)

Take and verify a matching backup before deployment. Drain writers and long transactions
before starting the new backend. Startup applies 0009 under the existing migration lock.
Changing the four customer item price columns from numeric(15,2) to numeric removes the
fixed scale. PostgreSQL takes exclusive table locks for the metadata changes. Range checks
enforce the previous integer bound for new writes without scanning existing rows.
There is no backfill or change to old prices, revisions, supplier items or currency totals.

Deploy the matching UI and refresh open tabs before resuming writes. Old editors can
round calculated prices. API consumers copying lines must retain fractional cents.
Check readiness and reload a six-unit quote with net revenue 7000.00. The unit price
should retain the precision of 7000 / 6. Before writes resume, a rollback requires
restoring the matching pre-upgrade database and image together. After new writes,
roll forward to preserve the new precision and all intervening edits.

## Upgrading from v0.14.0 to v0.14.1

1. Drain old replicas and stop writes before starting the new image. An old process would
   still use the old permission rules. Keep the existing Compose project, volumes,
   configuration and secrets. Keep demo seeding disabled.
2. Startup takes the existing advisory lock and applies pending migrations by hash.
   On v0.14.0 the asset type migration first creates a concurrent index and upgrades
   register references. Classification defaults to Lead on previously unclassified clients.
   The action expansion, nullable AI history scope, index repair and classification
   name normalization then run transactionally with the ledger.
   Existing role assignments and explicit grants are retained. See the
   [mapping](../../docs/rbac-actions.md) for the new grants and financial visibility policy.
   Restart skips recorded migrations, including after an administrator revokes a grant.
3. No manual migrations or bootstrap credentials are needed. Check health, sign-in,
   the active role, project visibility, inventory history and client counts before
   restoring traffic. Deploy the matching UI and refresh open tabs. If startup fails,
   correct the cause and restart the same image. Prefer a forward fix once writes resume.
   A previous image rejects newer ledger hashes. For downgrade,
   stop writes and restore the matching pre-upgrade backup, image, uploads and secrets
   together, reconciling later writes before switching traffic.

## First startup and restart

1. Configure the database and administrator credentials as described in the
   [deployment guide](../../deploy/README.md). Ensure the application role can create a schema
   and objects in `public`. Leave demo seeding off in production.
2. Start the new image. Before listening, the backend takes a PostgreSQL advisory lock and
   applies the baseline and all subsequent migrations. A transaction creates the Drizzle ledger,
   schema, functions, triggers, roles, grants and business defaults. The backend verifies
   the ledger and probes the tables. A separate transactional bootstrap creates the first
   administrator once, even when multiple replicas start.
3. Check `bun run db:ready` in the server directory, `/api/health` and administrator sign-in
   before switching traffic. Remove both bootstrap variables after successful initialization.
   Restarts reuse the same database and skip recorded SQL by hash.

A populated database without a matching baseline stops startup. Check the connection target
and image version. Nothing resets the database or imports earlier data. If initial SQL fails,
fix the cause and retry. If administrator creation fails after schema initialization, correct
the credentials and restart. For rollback, stop writes, preserve any new data for reconciliation
and return traffic to the previous image with its original database and matching files and secrets.

## Schema changes

`db/schema/` contains the Drizzle ORM definitions. From `server/`, use `bun run db:generate --name <name>`
for the next schema change or `bun run db:generate:custom --name <name>` for data, functions or triggers.
Commit new SQL, snapshots and journal entries under `db/initial/` with tests. Published SQL is
hash-tracked. Always append a migration and keep the baseline unchanged.

Use `bun run db:check` to check Drizzle metadata and `bun run db:migrate` for a standalone
migration run. Test both fresh initialization and incremental changes on disposable databases.
See [testing](../../docs/testing.md) for PostgreSQL, HTTP and demo data checks.

## Upgrade to scoped asset types (0001)

Update catalog API/MCP clients to include `scope` for type reads and writes.

The migration builds the asset type lookup index concurrently. It then updates
the catalog and only relinks assets that need a distinct type in the other register.
Allow time for the index build, the catalog lock and the affected row updates.
The remaining backfill and ledger update are transactional. On retry after an
interrupted build, migration 0005 rebuilds an invalid `idx_internal_assets_type`
automatically. Only that recovery path blocks asset writes for a full index rebuild.

PCs, phones, monitors, SIMs and Office licenses keep their personal IDs. Servers,
NAS and UPS units keep their internal IDs. Custom types follow existing placements.
Transfers count as internal. A type needed on both sides, the default Other type,
and unused custom types each get independent entries in both registers. Inactive
status is preserved. Relinked assets advance their version without adding a move.
Refresh cached type IDs from the destination directory before changing registers.

Before restoring traffic, check the asset and placement history counts against
the backup. This query should return zero.

```sql
SELECT count(*) FROM internal_assets a
LEFT JOIN inventory_options o ON o.id = a.type
WHERE o.kind IS DISTINCT FROM 'type'
   OR o.scope IS DISTINCT FROM CASE WHEN a.placement = 'personal' THEN 'personal' ELSE 'internal' END;
```

## Client classifications (0002)

The additive migration seeds six options, assigns the constant default ID
`lead` to all existing clients (including disabled and own-company rows), and
indexes and validates the foreign key. The constant default avoids rewriting
client rows. Allow a maintenance window for the table lock, index build and scan.

Migration 0006 uses canonical decomposition before lowercasing on UTF-8 databases.
This makes `É` and `é` conflict even with the C locale. The upgrade from v0.14.0
builds a unique index on the normalized names. If an intermediate build already
stored equivalent names, startup retains the original index, names, IDs and client
links. Only those databases use an indexed trigger to serialize equivalent inserts
and renames at the application's default READ COMMITTED isolation level.
Other server encodings retain the original index and local case rules.

Compare the client count with the backup before accepting traffic. Immediately
after migration the second count should be zero.

```sql
SELECT count(*) AS clients, count(*) FILTER (WHERE classification_id <> 'lead') AS exceptions
FROM clients;
```

Older API callers may omit `classificationId`. Creation uses the default, updates
preserve the assignment, and old Excel templates remain valid. Use
`GET /api/clients/classifications` to resolve IDs. MCP clients can use
`praetor_retrieve` and `praetor_mutate` on the same paths. The previous server
rejects the newer ledger. Prefer a forward fix after writes resume. To roll back,
stop writes, reconcile newer changes and restore the backup and matching image.

## Product packages (0007 and 0008)

Use a verified pre-upgrade backup of the database, uploads and configuration. Drain writers, then
start the new backend before deploying the matching UI. Refresh open tabs before resuming writes.
The automatic upgrade creates two catalog tables and adds nullable JSONB to the four customer
line tables. Expect brief exclusive table locks for the additive DDL. Existing rows need no
backfill. No historical snapshot, product or price is rewritten. Startup probes the new tables and
columns before listening. Migration 0008 grants the corresponding package actions once to roles
with catalog view and the matching existing action. No new configuration is needed.

Verify health, migration readiness, a custom role's grants, line counts and a saved document's
totals and history. Refresh any open editor after the upgrade. Earlier clients can read plain
lines. The server rejects replacements that silently discard a group. Avoid mixing writers.
On failure correct the cause and restart the same image.
An older image rejects newer ledger entries. To downgrade before writes resume, restore the
verified backup, matching image, uploads and secrets together. After writes resume, roll forward
with a corrective migration to protect new documents and grants.

### API and MCP

Use `praetor_retrieve` for `GET /api/v2/product-packages` and `praetor_mutate` with a full token for
POST, PUT or DELETE. Each operation uses the same REST action guards. The v2 catalog body contains
`name`, a unique `packageCode` on creation and ordered `items`, each with only a `productId` (1 to 500 distinct products).
Set the initial quantity to 1 per product when adding the package to a new document. Adjust
quantities and durations on the commercial lines. The optional `notes` field holds up to 2,000 characters for internal use. On PUT, omit
it to retain the previous value or send `null` or blank text to clear it. Exclude catalog notes
from `packageGroup`, document lines and previews.
Fetch authorized product prices through the existing products API. Expand to ordinary
commercial lines with the same `packageGroup` on each member. Supply a fresh UUID `instanceId`,
the copied `name` and `collapsed: false` for each insertion. To show a single line set `collapsed`
to true on every member of that instance. Retain the complete item array when updating documents.
This object only describes presentation and confers no catalog rights. Invoice creation linked
to an order copies the grouping of matching source line IDs only with order read access. No separate package price exists.

When replacing items, preserve each retained line's group. If the edit removes the last member of
a package, include that instance UUID in the optional `removedPackageGroupIds` array on the
document PUT. Send only groups deliberately removed from the version you opened. A missing
group or lost membership on a retained line without this acknowledgement returns HTTP 409.
Fetch the current document and reapply the edit. Updates without items and plain documents
need no new fields. This safeguard covers grouping loss and does not provide general version checks.
