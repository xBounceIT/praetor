# Mutation ownership at a16f143

167 HTTP operations from `docs/api/openapi.json` (all POST, PUT, PATCH and DELETE). Includes both package aliases and non-writing POSTs. Ownership is proposed by domain. Every row except Verified¹ is pending domain verification. The last column names the primary test to add, even where partial controls already exist.

- Intent — retry the same UUID after response loss, then create identical data under another UUID.
- CAS — change a record, attempt stale edit and delete, repeat with an unrelated record changed.
- Transition — race two allowed moves from the same version. Assert one legal transition and one set of side effects.
- Batch — replay partially successful imports per stable item or retry an atomic batch as one intent. Preserve distinct duplicate-looking rows.
- Credential — enforce native rotation, one-time consumption, session and account boundaries. Never replay secrets.
- External — exercise failure and compensation with local fakes only.
- Read — verify no domain write. Keep rate limits, auth and audit.
- Verified¹ — see `read-all retries` and `receipts serialize` in `server/test/postgres/entry-flow.test.ts` and `test/services/notifications.test.ts`.

## REST and UI

Route evidence is the generated OpenAPI method and path, registered in `server/app.ts`. UI evidence below lists client write calls from `services/api/*.ts`, including multiple callers of the same route. UI imports use these same boundaries. Check delegated helpers and direct auth calls as well.

### Identity

| Method | Path | Test |
|---|---|---|
| POST | `/api/auth/activity` | Credential |
| POST | `/api/auth/switch-role` | Credential |
| POST | `/api/auth/sign-in/email` | Credential |
| POST | `/api/auth/sign-out` | Credential |
| POST | `/api/auth/change-password` | Credential |
| POST | `/api/auth/sign-in/sso` | Credential |
| POST | `/api/auth/sso/saml2/sp/acs/{providerId}` | Credential |
| POST | `/api/users/` | Intent |
| DELETE | `/api/users/{id}` | CAS |
| PUT | `/api/users/{id}` | HR fields and rates only · expectedHr and expectedHourlyCostPeriods with key · `HR edits preserve` in entry-flow.test.ts. Account and identity edits remain outside this contract. |
| PUT | `/api/users/{id}/roles` | CAS |
| POST | `/api/users/{id}/assignments` | Transition |
| POST | `/api/settings/mcp-tokens` | Credential |
| DELETE | `/api/settings/mcp-tokens/{id}` | Credential |
| POST | `/api/settings/personal-access-token/renew` | Credential |
| POST | `/api/work-units/` | Create by UUID, replay current visible center · `competence center intents` in entry-flow.test.ts |
| DELETE | `/api/work-units/{id}` | expectedVersion query, 204 replay · `competence center intents` in entry-flow.test.ts |
| PUT | `/api/work-units/{id}` | expectedDetailsVersion for details, both expected ID lists for managers · `competence center intents` in entry-flow.test.ts |
| POST | `/api/work-units/{id}/users` | expectedUserIds, replay acknowledgment · `competence center intents` in entry-flow.test.ts |
| POST | `/api/roles/` | Intent |
| DELETE | `/api/roles/{id}` | CAS |
| PUT | `/api/roles/{id}` | CAS |
| PUT | `/api/roles/{id}/permissions` | CAS |

### Reporting

| Method | Path | Test |
|---|---|---|
| POST | `/api/ai/validate-model` | External |
| POST | `/api/reports/ai-reporting/sessions` | Intent |
| PATCH | `/api/reports/ai-reporting/sessions/{id}` | CAS |
| POST | `/api/reports/ai-reporting/sessions/{id}/archive` | Transition |
| POST | `/api/reports/ai-reporting/chat/stream` | External |
| POST | `/api/reports/ai-reporting/chat/edit-stream` | External |
| POST | `/api/reports/ai-reporting/chat` | External |
| POST | `/api/reports/time-report/generate` | Read |
| POST | `/api/reports/time-report/export.csv` | Read |

### Preferences

| Method | Path | Test |
|---|---|---|
| POST | `/api/views/` | Keyed creation with 24-hour receipts. See view creation below. |
| PUT | `/api/views/{id}/default` | CAS |
| DELETE | `/api/views/{id}` | CAS |
| PUT | `/api/views/{id}` | CAS pending. Desktop owner hides a column while a second editor renames the view. StandardTable sends only the changed name and retains the saved layout. |
| PUT | `/api/views/{id}/shares` | CAS |
| PUT | `/api/settings/` | CAS |
| PUT | `/api/general-settings/` | CAS |
| PUT | `/api/document-code-templates/` | CAS |
| PUT | `/api/revision-code-template/` | CAS |
| PUT | `/api/branding/` | CAS on `expectedCompanyName` (nullable). The desktop form sends its original name. Identical retries acknowledge current state without a receipt. See `branding.test.ts` and `brandingRepo.test.ts`. |
| DELETE | `/api/branding/logo` | External |
| POST | `/api/branding/logo` | External |

### CRM

| Method | Path | Test |
|---|---|---|
| POST | `/api/clients/classifications` | Intent |
| DELETE | `/api/clients/classifications/{id}` | CAS |
| PUT | `/api/clients/classifications/{id}` | CAS |
| POST | `/api/clients/` | Intent |
| POST | `/api/clients/bulk` | Batch |
| DELETE | `/api/clients/{id}` | CAS |
| PUT | `/api/clients/{id}` | Client form sends changed fields and their original values in `expected`, including primary aliases for contact changes. A stale or incomplete comparison returns 409. Legacy callers may omit `expected`. No receipt replay. See `ClientsView.test.tsx` and `clientEdits.postgres.test.ts`. |
| POST | `/api/clients/profile-options/{category}` | Intent |
| DELETE | `/api/clients/profile-options/{category}/{id}` | CAS |
| PUT | `/api/clients/profile-options/{category}/{id}` | CAS |
| POST | `/api/suppliers/` | Intent |
| POST | `/api/suppliers/bulk` | Batch |
| DELETE | `/api/suppliers/{id}` | CAS |
| PUT | `/api/suppliers/{id}` | Field CAS via optional body `expected` (original values of all patched fields, including primary aliases for contacts). The supplier form ignores repeated submits while saving and keeps newer edits as a draft. Verified by `pending saves` in SuppliersView, `supplierEdits.postgres.test.ts` and `supplier form merges` in PostgreSQL HTTP/MCP tests. No receipt replay. |

### Projects

| Method | Path | Test |
|---|---|---|
| POST | `/api/projects/` | Verified keyed project creation with optional atomic `draftTasks` and assignments. See `project creation commits` in `server/test/postgres/entry-flow.test.ts` and `projectHandlers.test.ts`. A new key creates a distinct project. |
| DELETE | `/api/projects/{id}` | Send the list/detail `deleteVersion` in the query with a key. See `project deletion compares` in `server/test/postgres/entry-flow.test.ts`. Unversioned legacy deletion remains unconditional. |
| PUT | `/api/projects/{id}` | Verified for versioned edits — `project edits serialize` in `server/test/postgres/entry-flow.test.ts`, `projectEditPatch.test.ts` and `projectHandlers.test.ts`. Send the opaque project `version` with the UUID. Legacy unversioned edits remain unconditional. |
| POST | `/api/projects/{id}/users` | Send expectedUserIds from GET users and a key. See `adds one task user` in `server/test/postgres/entry-flow.test.ts`. |
| POST | `/api/projects/{projectId}/rules` | Create with a distinct key per rule. Verified by `rule intents serialize` in `server/test/postgres/entry-flow.test.ts`. |
| DELETE | `/api/projects/{projectId}/rules/{ruleId}` | Send configVersion in the query with the key. Verified by `rule intents serialize` in `server/test/postgres/entry-flow.test.ts`. |
| PUT | `/api/projects/{projectId}/rules/{ruleId}` | Send configVersion in the body with the key. Verified by `rule intents serialize` in `server/test/postgres/entry-flow.test.ts`. |
| POST | `/api/projects/resales/categories` | Verified · resale intents |
| DELETE | `/api/projects/resales/categories/{id}` | Verified · resale intents |
| PUT | `/api/projects/resales/categories/{id}` | Verified · resale intents |
| POST | `/api/projects/resales/` | Verified · resale intents |
| DELETE | `/api/projects/resales/{id}` | Verified · resale intents |
| PUT | `/api/projects/resales/{id}` | Verified · resale intents |
| POST | `/api/projects/resales/{id}/activities` | Verified · resale intents |
| DELETE | `/api/projects/resales/{id}/activities/{activityId}` | Verified · resale intents |
| PUT | `/api/projects/resales/{id}/activities/{activityId}` | Verified · resale intents |
| POST | `/api/tasks/` | Intent verified in `task metadata intents` (PostgreSQL). Keyed retries replay the current task. |
| DELETE | `/api/tasks/{id}` | CAS verified in the same test. Keyed requests require query `deleteVersion` covering assignments and entry links. |
| PUT | `/api/tasks/{id}` | CAS verified for metadata. Keyed clients send body `version`. Unkeyed clients retain legacy behavior. Recurrence refresh is separate. |
| POST | `/api/tasks/{id}/users` | Send expectedUserIds from GET users?excludeAutomatic=true and a key. See `adds one task user` in `server/test/postgres/entry-flow.test.ts`. |
| PUT | `/api/tasks/{id}/users/{userId}` | Keyed addition acknowledges a replay even after later unassignment. See `adds one task user` in `server/test/postgres/entry-flow.test.ts`. |

**Resale intents** — `server/test/postgres/entry-flow.test.ts` covers all nine writes, two sessions, independent adds, rollback, stale writes, revoked permission and an MCP replay. `test/components/projects/ResalesView.test.ts` covers retry identity. Send one UUID v4 per intent as `Idempotency-Key` or MCP `idempotencyKey`. For keyed PUT/DELETE also send query `expectedUpdatedAt` from that row (0 for null). Each child change advances the parent delete version. Changed siblings keep their own versions. Authorized retries within 24 hours return live data, 404 for a missing resource or 204 for an acknowledged parent/category deletion. Without a key there is no replay protection. No dedicated job, import or webhook writes these records.

The activity insert returns `createdActivityId` alongside the resale. For compatibility, writers keep the resale ID in the 24-hour receipt. Both old and new readers return the current resale on replay, without guessing the created activity. The dialog preserves later edits for copying when the target is unknown.

The new reader can also resolve a child ID within the original parent, which is bound by the request fingerprint. Do not switch writes to child IDs while any older reader can receive retries. An older reader would look up the child ID as a resale and could return 404 until the receipt expires. If that occurs, roll forward and retry the unchanged request with the same valid key. Leave receipts and the migration ledger intact. This change adds no migration. An image-only downgrade after a ledger advance is unsupported.

### Inventory

Verified² covers HTTP retries in `inventory retries preserve one intent` and the existing inventory tests in `server/test/postgres/entry-flow.test.ts`. These exercise dedicated MCP writes, including a subscription replay across transports and a movement replay after another edit. Desktop response loss was checked on subscription creation. Flag writes require a supplied pair version for stale detection. Import receipts identify the immutable batch. The user deletion FK and placement trigger still release equipment independently.

| Method | Path | Test |
|---|---|---|
| POST | `/api/inventory/archive` | Verified² Batch |
| POST | `/api/inventory/assets` | Verified² Intent |
| DELETE | `/api/inventory/options/{id}` | Verified² CAS |
| PUT | `/api/inventory/options/{id}` | Verified² CAS |
| POST | `/api/inventory/subscriptions` | Verified² Intent |
| POST | `/api/inventory/options` | Verified² Intent |
| PUT | `/api/inventory/assets/{id}` | Verified² CAS |
| PUT | `/api/inventory/subscriptions/{id}` | Verified² CAS |
| PUT | `/api/inventory/people/{userId}/flags/{flagId}` | Verified² CAS |

### Time

| Method | Path | Test |
|---|---|---|
| DELETE | `/api/entries/` | Keyed cleanup via taskId. See recurring intents in entry-flow.test.ts |
| POST | `/api/entries/` | Verified in entry intents and entry MCP retries (entry-flow.test.ts), DailyView and WeeklyView |
| DELETE | `/api/entries/{id}` | Verified in entry intents (entry-flow.test.ts) and WeeklyView. CAS requires version |
| PUT | `/api/entries/{id}` | Verified in entry intents and entry MCP retries (entry-flow.test.ts) |
| POST | `/api/entries/recurring/generate` | Recurring intents in entry-flow.test.ts and entries.test.ts |
| POST | `/api/entries/recurring/stop` | GET stop/{id} revision plus intent key. Recurring intents in entry-flow.test.ts and desktop manager confirmation |
| POST | `/api/entries/recurring/refresh` | Recurring intents in entry-flow.test.ts and entries.test.ts |
| DELETE | `/api/ril-drafts/{monthKey}` | RIL intents (entry-flow.test.ts) and RilView. Keyed PUT requires version in body, DELETE in query. |
| PUT | `/api/ril-drafts/{monthKey}` | RIL intents (entry-flow.test.ts) and RilView. Keyed PUT requires version in body, DELETE in query. |

### Catalog

The `product intents` test in `server/test/postgres/entry-flow.test.ts` covers products, types, categories and subcategories. Their lists include an opaque `version` for each row. Use one UUID v4 per action in `Idempotency-Key` (MCP `idempotencyKey` per item). PUT and DELETE with a key require `expectedVersion` in the query (400 if missing, 409 on a changed or missing target). Subcategories retain the type and category scope. Versions include stored identity and fields, excluding derived counts. They compare state, so changing a product and restoring all stored values may restore its version. A product PUT patches the submitted fields and validates changed internal classifications. Replaying a keyed write within 24 hours returns the current authorized row by original ID or 404 after removal. Replayed deletes return 204. Without a key, supplying the version still checks state. Without either parameter writes remain unconditional.

#### Packages

Package tests in `server/test/postgres/entry-flow.test.ts` cover both aliases, session and MCP replay, competing replacements, stale deletion, permissions and document snapshots. The desktop editor uses V2. See `test/components/catalog/InternalListingView.test.tsx` for draft retries and cloning.

Use `GET ?withVersion=true` and pass the selected row’s `version` as query parameter `expectedVersion` for PUT and DELETE. Both aliases share one state digest covering identity, metadata, ordered links and quantities. PUT replaces all links. Use an Idempotency-Key UUID v4 per intent (MCP `idempotencyKey` per item). Keyed edits and deletes require the version (400 if missing, 409 if stale). Keyed creates and edits return the current authorized row on replay or 404 after deletion. Delete replays return 204. Keys expire after 24 hours. Omitting both parameters retains unconditional legacy behavior without replay or stale-write protection.

| Method | Path | Test |
|---|---|---|
| POST | `/api/product-packages/` | Verified · package intents |
| DELETE | `/api/product-packages/{id}` | Verified · package intents |
| PUT | `/api/product-packages/{id}` | Verified · package intents |
| POST | `/api/v2/product-packages/` | Verified · package intents |
| DELETE | `/api/v2/product-packages/{id}` | Verified · package intents |
| PUT | `/api/v2/product-packages/{id}` | Verified · package intents |
| POST | `/api/products/` | Verified · product intents |
| DELETE | `/api/products/{id}` | Verified · product intents |
| PUT | `/api/products/{id}` | Verified · product intents |
| POST | `/api/products/internal-categories` | Verified · product intents |
| DELETE | `/api/products/internal-categories/{id}` | Verified · product intents |
| PUT | `/api/products/internal-categories/{id}` | Verified · product intents |
| POST | `/api/products/internal-subcategories` | Verified · product intents |
| DELETE | `/api/products/internal-subcategories/{name}` | Verified · product intents |
| PUT | `/api/products/internal-subcategories/{name}` | Verified · product intents |
| POST | `/api/products/internal-types` | Verified · product intents |
| DELETE | `/api/products/internal-types/{id}` | Verified · product intents |
| PUT | `/api/products/internal-types/{id}` | Verified · product intents |

### Sales

| Method | Path | Test |
|---|---|---|
| POST | `/api/sales/quote-communication-channels/` | Intent verified across sessions and MCP, including retry after deletion (entry-flow.test.ts, channel intents) |
| DELETE | `/api/sales/quote-communication-channels/{id}` | Intent and CAS verified with updatedAt query (entry-flow.test.ts, channel intents) |
| PUT | `/api/sales/quote-communication-channels/{id}` | Intent and CAS verified with updatedAt body and competing edits (entry-flow.test.ts, channel intents) |
| PATCH | `/api/sales/client-quotes/{id}/revisions/{revisionId}` | Key + expectedTitle (null when untitled), desktop + REST + MCP |
| POST | `/api/sales/client-quotes/{id}/revisions/{revisionId}/restore` | Key + expectedUpdatedAt query, desktop + REST + MCP, replay until document changes |
| POST | `/api/sales/client-quotes/` | Key per confirmed creation or duplication. Desktop retry, same and distinct REST + MCP intents on PG18. |
| DELETE | `/api/sales/client-quotes/{id}` | Key + expectedVersion from displayed updatedAt. Desktop, REST and MCP stale rejection and 204 retry on PG18. |
| PUT | `/api/sales/client-quotes/{id}` | Key + displayed updatedAt in body. Desktop response loss, concurrent REST + MCP updates and stale conflict on PG18. |
| POST | `/api/sales/client-quotes/{id}/promote` | Key + expectedVersion from quote.updatedAt and candidateId in body. Same-key replay and stale selection verified on PG18, desktop and MCP. |
| POST | `/api/sales/client-quotes/{id}/promotion/rollback` | Key + expectedVersion, offerId, candidateId and offerVersion from quote.linkedOfferUpdatedAt. Edited draft and replacement protected on PG18, desktop and MCP. |
| POST | `/api/sales/client-quotes/{id}/versions/{versionId}/restore` | expectedVersion (displayed updatedAt) required with key. REST + MCP replay, stale conflict and sent snapshot verified on PG18 (entry-flow, desktop). |
| PATCH | `/api/sales/client-offers/{id}/revisions/{revisionId}` | Key + expectedTitle (null when untitled), desktop + REST + MCP |
| POST | `/api/sales/client-offers/{id}/revisions/{revisionId}/restore` | Key + expectedUpdatedAt query, desktop + REST + MCP, replay until document changes |
| POST | `/api/sales/client-offers/` | Key + expectedVersion from accepted quote.updatedAt. Legacy conversion replay on desktop, REST and MCP. |
| DELETE | `/api/sales/client-offers/{id}` | Key + expectedVersion from displayed updatedAt. Desktop, REST and MCP stale rejection and 204 retry on PG18. |
| PUT | `/api/sales/client-offers/{id}` | Key + displayed updatedAt in body. Desktop response loss, concurrent REST + MCP updates and stale conflict on PG18. |
| POST | `/api/sales/client-offers/{id}/revert-to-draft` | Key + expectedVersion from displayed offer.updatedAt. Desktop, REST + MCP protect a later decision. |
| POST | `/api/sales/client-offers/{id}/versions/{versionId}/restore` | expectedVersion (displayed updatedAt) required with key. REST + MCP replay, stale conflict and sent snapshot verified on PG18 (entry-flow, desktop). |
| POST | `/api/clients-orders/` | Intent • Verified² |
| DELETE | `/api/clients-orders/{id}` | CAS • Verified² |
| PUT | `/api/clients-orders/{id}` | CAS • Verified² |
| POST | `/api/clients-orders/{id}/versions/{versionId}/restore` | Transition • Verified² |
| POST | `/api/invoices/` | Intent • Verified² |
| DELETE | `/api/invoices/{id}` | CAS • Verified² |
| PUT | `/api/invoices/{id}` | CAS • Verified² |

² Customer orders and invoices — `customer documents serialize` in `server/test/postgres/entry-flow.test.ts` and `test/services/customerIntent.test.ts`. Read `version` from the current list or write response. Submit it as `?expectedVersion=…` on edits, status/payment changes, restores and deletes (MCP `query.expectedVersion`). Required with a key, optional on legacy calls. Without a version, a stale browser cannot be distinguished from a deliberate edit. Creates take a fresh UUID v4 per intent. Send `Idempotency-Key` or MCP `idempotencyKey` on each write. For 24 hours a matching retry under the same account rechecks permissions and returns the same document version if still current and readable, or 409 if superseded. Delete retries acknowledge with 204 even after code reuse. Replays omit one-time supplier warnings and notifications. Legacy calls without a key may execute again. Offer acceptance and quote restoration are separate sales operations.

### Purchases

| Method | Path | Test |
|---|---|---|
| PATCH | `/api/sales/supplier-quotes/{id}/revisions/{revisionId}` | REST + MCP replay on a populated revision |
| POST | `/api/sales/supplier-quotes/{id}/revisions/{revisionId}/restore` | REST + MCP replay on a populated revision |
| POST | `/api/sales/supplier-quotes/` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| DELETE | `/api/sales/supplier-quotes/{id}` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| PUT | `/api/sales/supplier-quotes/{id}` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| POST | `/api/sales/supplier-quotes/{id}/versions/{versionId}/restore` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| POST | `/api/sales/supplier-quotes/{id}/attachments` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| DELETE | `/api/sales/supplier-quotes/{id}/attachments/{attachmentId}` | REST + MCP replay · PostgreSQL `supplier quote intents` |
| POST | `/api/accounting/supplier-orders/` | HTTP race with two sessions on one accepted quote |
| DELETE | `/api/accounting/supplier-orders/{id}` | PostgreSQL `supplier order retries` including restore replay via MCP |
| PUT | `/api/accounting/supplier-orders/{id}` | PostgreSQL `supplier order retries` including restore replay via MCP |
| POST | `/api/accounting/supplier-orders/{id}/versions/{versionId}/restore` | PostgreSQL `supplier order retries` including restore replay via MCP |
| POST | `/api/accounting/supplier-invoices/` | Verified in `supplier invoice retries` (PostgreSQL HTTP + MCP create replay) |
| DELETE | `/api/accounting/supplier-invoices/{id}` | Verified in `supplier invoice retries` (PostgreSQL HTTP + MCP create replay) |
| PUT | `/api/accounting/supplier-invoices/{id}` | Verified in `supplier invoice retries` (PostgreSQL HTTP + MCP create replay) |

For supplier quotes, send one UUID v4 per logical operation via `Idempotency-Key` or MCP `idempotencyKey`. Keyed PUT, both restores, upload and quote deletion require query `expectedUpdatedAt` (top-level on the MCP upload tool). On quote deletion also pass the sorted comma-separated IDs from the attachment list in `expectedAttachmentIds` (default empty). Revision title PATCH compares nullable `expectedTitle` in the body. Detach targets the immutable attachment ID. Authorized retries within 24 hours return the current resource or 404 if gone or replaced, and 204 for committed deletions. Upload receipts bind file bytes, name and MIME type. Database writes and receipts commit together. File cleanup after rollback or deletion and success audits are best effort. A process crash may leave orphaned files. Unkeyed clients have no replay guarantee.

Supplier orders accept one UUID v4 per action via `Idempotency-Key` or MCP `idempotencyKey`. Send `expectedQuoteUpdatedAt` in the create payload for the selected quote and query `expectedUpdatedAt` for keyed updates, restores and deletes. Replays within 24 hours return the live authorized order at its original recorded code and creation time, 404 after removal or a subsequent rename, or 204 for acknowledged deletion. Client order links follow a rename. Removing a referenced line or deleting its order returns 409. Legacy calls without a key have no replay guarantee.

For supplier invoices, use one UUID v4 per intent in `Idempotency-Key` or MCP `idempotencyKey`. Keyed PUT and DELETE require query `expectedUpdatedAt` from the invoice. When creating from an order, send `expectedOrderUpdatedAt` in the body to reject stale source data. Missing keys retain legacy execution. Payment is a cumulative amount, never an increment. The server calculates both totals at currency precision from the lines and the discount copied at conversion, rejecting contradictory totals and underpaid settlements. During the 24-hour receipt lifetime an authorized retry returns the live invoice at its recorded code and creation timestamp, 404 if missing or replaced, or 204 for a successful deletion. After a later rename, refresh the list. Success audits are best effort after commit.

New supplier invoices linked to an order store its document discount at creation. The response fields `orderDiscount` and `orderDiscountType` are read-only. Subsequent draft edits use this stored discount. Line replacements preserve request order. After draft, send only the status with the version precondition.

Upgrade supplier invoice writers and clients together. Stop old writers before startup applies migration `0023_supplier_invoice_conversion`. Verify readiness, a discounted conversion and a draft reload before accepting writes. No backfill runs. Existing invoices default to zero additional discount and retain their previous line ordering. Older writers ignore discounts and line positions. Roll forward after new writes, or restore the pre-upgrade backup and matching application together.

### Inbox

Verified¹ for single items — see `single inbox intents` and `distinct delete intents` in `server/test/postgres/entry-flow.test.ts`, plus `test/App.notifications.test.tsx`. A successful keyed retry acknowledges only the original action. A different delete of a missing item still returns 404 and the bell refreshes.

| Method | Path | Test |
|---|---|---|
| PUT | `/api/notifications/{id}/read` | Verified¹ |
| PUT | `/api/notifications/read-all` | Verified¹ |
| DELETE | `/api/notifications/{id}` | Verified¹ |

### Integrations

| Method | Path | Test |
|---|---|---|
| PUT | `/api/email/config` | CAS |
| POST | `/api/email/test` | External |
| POST | `/api/email/test-connection` | External |
| PUT | `/api/logs/siem/config` | CAS |
| POST | `/api/logs/siem/test` | External |
| POST | `/api/logs/siem/enable` | Transition |
| POST | `/api/logs/siem/disable` | Transition |
| POST | `/api/webhooks/` | Intent |
| DELETE | `/api/webhooks/{id}` | CAS |
| PUT | `/api/webhooks/{id}` | CAS |

## Client call sites

| File in services/api | Functions containing write calls |
|---|---|
| `ai.ts` | validateModel |
| `auth.ts` | login, signInWithSso, updatePassword, logout, recordActivity, switchRole |
| `branding.ts` | updateName, uploadLogo, deleteLogo |
| `clientOffers.ts` | create, update, revertToDraft, delete, restoreVersion, updateRevisionTitle, restoreRevision |
| `clientQuotes.ts` | create, update, promote, rollbackPromotion, delete, restoreVersion, updateRevisionTitle, restoreRevision |
| `clients.ts` | saveClassification, deleteClassification, create, createBulk, update, delete, createProfileOption, updateProfileOption, deleteProfileOption |
| `clientsOrders.ts` | create, update, delete, restoreVersion |
| `documentCodeTemplates.ts` | update |
| `email.ts` | updateConfig, sendTestEmail, testConnection |
| `employees.ts` | create, update, delete |
| `entries.ts` | create, update, delete, bulkDelete, generateRecurring, stopRecurring |
| `generalSettings.ts` | update |
| `inventory.ts` | saveAsset, saveSubscription, saveOption, importArchive, deleteType, setFlag |
| `invoices.ts` | create, update, delete |
| `logs.ts` | updateSiemConfig, testSiem, enableSiem, disableSiem |
| `notifications.ts` | markAsRead, markAllAsRead, delete |
| `productPackages.ts` | save, delete |
| `products.ts` | create, update, delete, createProductType, updateProductType, deleteProductType, createInternalCategory, updateInternalCategory, deleteInternalCategory, createInternalSubcategory, renameInternalSubcategory, deleteInternalSubcategory |
| `projectRules.ts` | create, update, delete |
| `projects.ts` | create, update, delete, updateUsers |
| `quoteCommunicationChannels.ts` | create, update, delete |
| `reports.ts` | createSession, renameSession, chat, chatStream, editMessageStream, archiveSession |
| `resales.ts` | create, update, delete, createActivity, updateActivity, deleteActivity, createCategory, updateCategory, deleteCategory |
| `revisionCodeTemplate.ts` | update |
| `rilDrafts.ts` | save, remove. Read version from GET (empty before first write). A reset keeps an empty revision. Use a fresh key per edit, replay unchanged failed operations only. Legacy writers without version can still replace the month. |
| `roles.ts` | create, rename, updatePermissions, delete |
| `settings.ts` | update, createMcpToken, revokeMcpToken, renewPersonalAccessToken |
| `supplierInvoices.ts` | create, update, delete |
| `supplierOrders.ts` | create, update, delete, restoreVersion |
| `supplierQuotes.ts` | create, update, delete, restoreVersion, updateRevisionTitle, restoreRevision, uploadAttachment, deleteAttachment |
| `suppliers.ts` | create, createBulk, update, delete |
| `tasks.ts` | create, update, delete, addUser, updateUsers |
| `timeReports.ts` | generate, exportCsv |
| `users.ts` | create, delete, updateAssignments, update, updateRoles |
| `views.ts` | setDefault, create, update, remove, replaceShares |
| `webhooks.ts` | create, update, delete |
| `workUnits.ts` | create, update, delete, updateUsers |

## MCP

Hidden transport `POST /api/mcp` in `server/routes/mcp.ts`. GET and DELETE return 405. Every name below has the `praetor_` prefix. Gateway authorization and direct service authorization must stay equivalent. Except for read-all, verification belongs to the domain owning the underlying operation.

| Domain | Tools and boundary |
|---|---|
| Infrastructure | `mutate`, `bulk_mutate` inject REST per item. Batch order is preserved, individual commits are independent. Keys only work on opted-in targets. |
| CRM | `save_crm_record`, `delete_crm_record`, `import_crm` delegate to clients or suppliers including bulk. |
| Inventory | `import_asset_archive`, `save_asset`, `move_asset`, `save_subscription`, `save_inventory_option`, `delete_asset_type`, `set_user_flag` in `inventory-mcp.ts` accept a key per operation. |
| Time | `create_time_entry`, `update_time_entry`, `delete_time_entry`, `bulk_create_time_entries`, `bulk_update_time_entries`, `bulk_delete_time_entries` call services directly. Time entry keys are per item. See entry MCP retries in entry-flow.test.ts. |
| Purchases and preferences | `upload_supplier_quote_attachment`, `upload_branding_logo` use multipart injection. |
| Inbox | `mark_notification_read`, `delete_notification`, `mark_all_notifications_read` inject REST. All three accept `idempotencyKey` per intent. |

### View creation

`POST /api/views` accepts a fresh UUID v4 in `Idempotency-Key` per intentional save. A matching key, account and normalized request returns the current owned view (201), 404 after deletion, 403 after loss of required permissions or 409 on key reuse with a different input. A duplicate report favorite with a distinct key retains its unique-name conflict. A missing key keeps legacy behavior. The UI supplies `X-Praetor-View-Owner` (URL-encoded account ID) as a precondition. It is never an authorization grant. An optional `X-Praetor-View-Role` checks the active role the same way.

The desktop table dialog reuses its key after a lost response until the draft changes, a save succeeds or a new dialog opens. Dashboard and time-report forms use the same helper. Replay is guaranteed only within the 24-hour window. Automatic legacy uploads are separate from these explicit saves. Evidence in `view creation distinguishes` (PostgreSQL REST), `viewCreation.test.ts` and desktop double-click plus lost response. MCP uses `praetor_mutate` and `praetor_bulk_mutate` with the same per-item `idempotencyKey`.

## Other writers and handoffs

| Domain | Entry point and existing control | Remaining verification |
|---|---|---|
| Identity | Better Auth GET SSO callback, session retrieval and middleware activity, first-login provisioning, role switch, password/account and token rotation | Race one-time callbacks, expiry and revocation. Never cache tokens or credential responses. |
| CRM | Client and supplier code advisory locks in the corresponding repositories | Code uniqueness does not identify a retry. Preserve per-row bulk outcomes and intentional creates. |
| Sales and purchases | Document code allocation, line replacement, revision history, version restores, promotion and rollback | Hold aggregate locks through dependent writes. Check transitions and concurrent renames against immutable identity. |
| Projects | `projectRulesScheduler.ts` → `projectRulesEvaluator.ts` uses config version and transactional notification writes. `webhooks.ts` dispatches after commit. | Race overlapping periods and edited rules. Delivery can fail after commit. Use a durable event ID and outbox only if reliable delivery is required. |
| Time | Task edits trigger recurring refresh. `timeEntries.ts`, hourly cost updates, `overtimeNotifications.ts` and overtime event records | Race refresh with manual edits, version changes and threshold crossings. |
| Integrations | `siem.ts` staging, queue flush, worker, cleanup and config refresh. Audit writes span all routes. Email tests call SMTP. | Separate attempts from business effects. Mock receivers, check leases, retries and expiry. No provider guarantee. |
| Browser views | StandardTable and useDashboardLayout scope preferences and preset migration by account and active role. Row counts remain account-wide. Ignore unowned presets and remove the old unowned filter on mount. | Desktop logout and login confirmed an empty saved filter and independent project layout. Same-scope concurrent local saves still use last writer wins. Server mutations are separate. |
| Reporting and files | AI stream creation, cancellation, edit and conversation writes. Logo and attachment storage can outlive SQL rollback. | Use local fakes, account scope, cleanup and recovery tests. |
| Infrastructure | Startup migration lock, readiness, legacy key/header encryption, bootstrap, demo refresh and manual seed script | Reboot on populated snapshots. Never discard production data or reset receipts on restart. |

No HTTP operation lacks a proposed domain. Ownership of cross-domain changes to `App.tsx`, `services/api/client.ts`, MCP dispatch, schema exports, migration numbering, generated OpenAPI and the shared HTTP fixture needs coordination. Regenerate OpenAPI and compare all method/path pairs when adding routes. New mutation tests must state whether a retry, a second intent, or a stale write is expected.
