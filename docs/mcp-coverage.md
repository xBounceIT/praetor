# MCP business operation coverage

The table covers the live OpenAPI document. Each row represents one method and path, grouped by API domain. The final column lists complementary tools without the `praetor_` prefix. A blank cell means use the gateway. A dedicated tool may aggregate multiple reads or return a narrower projection. It does not imply a separate API endpoint. Discovery uses `praetor_list_api_operations` and `praetor_describe_operation`. `praetor_get_current_user` reads the authenticated MCP context.

## Authorization and contracts

- GET uses `praetor_retrieve`. Write uses `praetor_mutate`. Both have bulk variants requiring `access.mcp.bulk` (25 independent requests). Query POST uses `praetor_time_report`. Multipart uses the named uploader. Download large quote attachments with the download tool.
- A live token requires an enabled user, current role membership, valid version, activity within the idle window and `access.mcp.view`. Full also requires `access.mcp.write`. Read-only tokens retain only read actions. GET and query POST support them. The generic mutation tools always require full access. Discovery is a capability catalog, not a grant. For exact request and response schemas use the method and template in the table. Business validators still apply.
- The matched Fastify route authorizes the operation again, including live custom grants, row assignments, visibility and audit rules. Removing a grant takes effect on the next call. The same allowlist applies to direct REST calls with MCP credentials. Newly added operations are denied until reviewed. Browser sessions and PATs are unchanged.
- CRM create, update and delete use scoped action checks. Import additionally needs `crm.clients.import` or `crm.suppliers.import`. Inspect the summary and each row even after HTTP 200. Only `crm.suppliers_all.view` exposes supplier details. Client detail visibility and all-client row scope are separate. Search and CSV operate on the serialized API result, including masking. CSV also requires `access.tables.export`. Excel preview and editable RIL workbook rendering are browser operations. No arbitrary local file access is provided.
- Document lists preserve the separate client and supplier view checks. Pass an opaque document number as `documentId` with the literal `{id}` slot. Project details, economics, HR costs, email visibility and time-entry costs remain independently scoped. Time report CSV requires `reports.time_report.export` in addition to report access.
- Inventory separates `inventory.own_assets.view` (current assignments and flags), `inventory.assets.view`, history, subscriptions and mutation grants. Personal register scope with global access can include other visible people. Use `my_inventory` to force the caller-only projection. Updates and type deletions require the current version. There is no REST delete for assets or subscriptions.
- API envelopes retain status, body, selected headers and truncation metadata. Domain wrappers flag non-success as MCP errors. Protocol/schema failures and pre-dispatch scope denials may be tool errors without HTTP status. A 409 requires reloading the record. Gateway bodies over 2 MiB are omitted. Search and CSV page non-paginated lists after the source response arrives. Apply API filters first. For `inventory/archive` and `inventory/me/assets`, the API pages first (maximum 50). Follow `nextOffset` without assuming a total. Inventory export omits sibling directories and flags. Never retry a successful write just because the body was omitted.

## Contract details

- Client creation requires `name` and `clientCode`. Supplier creation requires `name`, `supplierCode` and `vatNumber`. The API also checks fiscal identity rules. Send JSON booleans and numbers as such. A null value cannot stand in for false or zero. Omitting a code on update preserves it. Bulk import validates business rules per row after validating the request schema.
- The optional supplier fields `pec`, `iban` and `website` accept null to clear. The validator normalizes IBAN and disallows embedded credentials in HTTP(S) URLs. Read access to details requires `crm.suppliers_all.view`, including for search and export. Updates and deletion require the corresponding all-scope actions.
- For customer quotes, offers and orders, preserve the order of `items` and the complete package metadata. The API persists positions. Dedicated document reads use the same serializers as REST.
- Archive reads require full people visibility plus `inventory.assets.view` and `inventory.assets.history`. Import also requires `inventory.assets.create` and full token scope. Send 1–200 rows containing `code` and optional `employee`, `effectiveOn`, `returnedOn`. Missing dates stay unknown. A return before assignment rejects the batch. Imports count duplicates and audit the batch without creating users or changing stock. Search by employee or code, with a default limit of 25 and maximum of 50. Use `nextOffset` until null.

## Exclusions

Each excluded row names its boundary below. The restriction also applies to direct REST requests with an MCP token.

- **Session** covers browser authentication, identity-provider handshakes, session state, credential rotation and token management. An agent must never issue credentials or switch its own role.
- **Identity** covers account provisioning, account edits/deletion, role membership and permission policy. User directories, tracker catalogs, scoped HR reads and project assignments remain available.
- **Provider** covers model probes, email configuration and tests, and global settings containing provider keys. These can configure outbound connections or change instance-wide credentials.
- **Audit** excludes the system-wide audit trail and SIEM configuration, health, forwarding and tests. Operational logs can contain sensitive cross-domain context and forwarding can move it off the server.
- **Webhook** excludes callback destinations and signing configuration. Even listing targets can disclose infrastructure. Project rule selection remains subject to its API guard.
- **Stream** excludes interactive AI event streams that cannot be represented as a bounded tool reply. The JSON chat route remains available.

Outside OpenAPI, GET /api/health is operational only. POST /api/mcp is the transport itself, and GET and DELETE there respond with method not allowed. SPA, docs, automatic HEAD and CORS preflight are not business actions.

| Domain | Method | Template | Action | Access | Dedicated tools |
| --- | --- | --- | --- | --- | --- |
| accounting | GET | `/api/accounting/supplier-invoices/` | List supplier invoices | GET | list_invoices, search_records, export_records |
| accounting | POST | `/api/accounting/supplier-invoices/` | Create supplier invoice | write |  |
| accounting | PUT | `/api/accounting/supplier-invoices/{id}` | Update supplier invoice | write |  |
| accounting | DELETE | `/api/accounting/supplier-invoices/{id}` | Delete supplier invoice | write |  |
| accounting | GET | `/api/accounting/supplier-orders/` | List supplier sale orders | GET | list_orders, search_records, export_records |
| accounting | POST | `/api/accounting/supplier-orders/` | Create supplier sale order | write |  |
| accounting | GET | `/api/accounting/supplier-orders/sent-totals` | Net total of sent orders per supplier | GET |  |
| accounting | PUT | `/api/accounting/supplier-orders/{id}` | Update supplier sale order | write |  |
| accounting | DELETE | `/api/accounting/supplier-orders/{id}` | Delete supplier sale order | write |  |
| accounting | GET | `/api/accounting/supplier-orders/{id}/versions` | List versions for a supplier sale order | GET |  |
| accounting | GET | `/api/accounting/supplier-orders/{id}/versions/{versionId}` | Get a single supplier sale order version | GET |  |
| accounting | POST | `/api/accounting/supplier-orders/{id}/versions/{versionId}/restore` | Restore a supplier sale order to a prior version | write |  |
| ai | POST | `/api/ai/validate-model` | Validate that a model exists on the selected provider | excluded · provider |  |
| auth | POST | `/api/auth/activity` | Record activity for the current browser session | excluded · session |  |
| auth | POST | `/api/auth/change-password` | Change the account password | excluded · session |  |
| auth | GET | `/api/auth/get-session` | Read the Better Auth browser session | excluded · session |  |
| auth | GET | `/api/auth/me` | Read the current Praetor user | excluded · session |  |
| auth | GET | `/api/auth/providers` | List configured SSO providers | excluded · session |  |
| auth | POST | `/api/auth/sign-in/email` | Sign in with email and password | excluded · session |  |
| auth | POST | `/api/auth/sign-in/sso` | Start single sign-on | excluded · session |  |
| auth | POST | `/api/auth/sign-out` | Sign out and revoke browser sessions | excluded · session |  |
| auth | GET | `/api/auth/sso/callback/{providerId}` | Complete OIDC sign-in | excluded · session |  |
| auth | POST | `/api/auth/sso/saml2/sp/acs/{providerId}` | Complete SAML sign-in | excluded · session |  |
| auth | GET | `/api/auth/sso/saml2/sp/metadata` | Read SAML service provider metadata | excluded · session |  |
| auth | POST | `/api/auth/switch-role` | Switch active Praetor role | excluded · session |  |
| branding | GET | `/api/branding/` | Get public app branding | GET |  |
| branding | PUT | `/api/branding/` | Update the company display name | write |  |
| branding | GET | `/api/branding/logo` | Get the uploaded company logo image | GET |  |
| branding | POST | `/api/branding/logo` | Upload the company logo | multipart | upload_branding_logo |
| branding | DELETE | `/api/branding/logo` | Remove the company logo | write |  |
| clients-orders | GET | `/api/clients-orders/` | List client orders | GET | list_orders, search_records, export_records |
| clients-orders | POST | `/api/clients-orders/` | Create client order | write |  |
| clients-orders | PUT | `/api/clients-orders/{id}` | Update client order | write |  |
| clients-orders | DELETE | `/api/clients-orders/{id}` | Delete client order | write |  |
| clients-orders | GET | `/api/clients-orders/{id}/versions` | List versions for a client order | GET |  |
| clients-orders | GET | `/api/clients-orders/{id}/versions/{versionId}` | Get a single client order version | GET |  |
| clients-orders | POST | `/api/clients-orders/{id}/versions/{versionId}/restore` | Restore a client order to a prior version | write |  |
| clients | GET | `/api/clients/` | List clients | GET | list_clients, search_records, export_records |
| clients | POST | `/api/clients/` | Create client | write | save_crm_record |
| clients | POST | `/api/clients/bulk` | Create multiple clients with per-row results | write | import_crm |
| clients | GET | `/api/clients/classifications` | List client classifications with stable IDs and the default | GET |  |
| clients | POST | `/api/clients/classifications` | Create a client classification | write |  |
| clients | PUT | `/api/clients/classifications/{id}` | Rename a client classification without changing assignments | write |  |
| clients | DELETE | `/api/clients/classifications/{id}` | Delete an unused, non-default client classification | write |  |
| clients | GET | `/api/clients/profile-options/{category}` | List client profile options for category | GET |  |
| clients | POST | `/api/clients/profile-options/{category}` | Create client profile option | write |  |
| clients | PUT | `/api/clients/profile-options/{category}/{id}` | Update client profile option | write |  |
| clients | DELETE | `/api/clients/profile-options/{category}/{id}` | Delete client profile option | write |  |
| clients | PUT | `/api/clients/{id}` | Update client | write | save_crm_record |
| clients | DELETE | `/api/clients/{id}` | Delete client | write | delete_crm_record |
| document-code-templates | GET | `/api/document-code-templates/` | List document code templates | GET |  |
| document-code-templates | PUT | `/api/document-code-templates/` | Update document code templates | write |  |
| document-code-templates | GET | `/api/document-code-templates/preview` | Preview the next document code | GET |  |
| email | GET | `/api/email/config` | Get email configuration | excluded · provider |  |
| email | PUT | `/api/email/config` | Update email configuration | excluded · provider |  |
| email | POST | `/api/email/test` | Send test email | excluded · provider |  |
| email | POST | `/api/email/test-connection` | Test SMTP connection | excluded · provider |  |
| entries | GET | `/api/entries/` | List time entries | GET | list_time_entries |
| entries | POST | `/api/entries/` | Create time entry | write | create_time_entry, bulk_create_time_entries |
| entries | DELETE | `/api/entries/` | Bulk delete time entries | write |  |
| entries | POST | `/api/entries/recurring/generate` | Generate time entries from recurring templates | write |  |
| entries | POST | `/api/entries/recurring/refresh` | Refresh placeholders after editing a recurring task | excluded · destructive schedule refresh |  |
| entries | GET | `/api/entries/recurring/stop/{id}` | Prepare a scoped recurrence stop confirmation | excluded · destructive schedule stop |  |
| entries | POST | `/api/entries/recurring/stop` | Stop a schedule and remove the confirmed scoped entries atomically | excluded · destructive schedule stop |  |
| entries | PUT | `/api/entries/{id}` | Update time entry | write | update_time_entry, bulk_update_time_entries |
| entries | DELETE | `/api/entries/{id}` | Delete time entry | write | delete_time_entry, bulk_delete_time_entries |
| general-settings | GET | `/api/general-settings/` | Get global settings | excluded · provider |  |
| general-settings | PUT | `/api/general-settings/` | Update global settings | excluded · provider |  |
| inventory | GET | `/api/inventory/archive` | Read imported history by code or employee, latest imports first. Requires full people visibility. | GET | list_asset_archive, search_records, export_records |
| inventory | POST | `/api/inventory/archive` | Import historical records only. Omitted or null dates are unknown. Requires full people visibility. | write | import_asset_archive |
| inventory | GET | `/api/inventory/assets` | List visible assets, assignment options and personal flags | GET | list_assets, get_asset, inventory_directory, search_records, export_records |
| inventory | POST | `/api/inventory/assets` | Create internal asset | write | save_asset |
| inventory | PUT | `/api/inventory/assets/{id}` | Replace internal asset | write | save_asset, move_asset |
| inventory | GET | `/api/inventory/assets/{id}/history` | Placement history, latest first, scoped to visible people | GET | asset_history |
| inventory | GET | `/api/inventory/me/assets` | Current personal assignments and selected flags of the authenticated account | GET | my_inventory, list_assets, inventory_directory, search_records, export_records |
| inventory | GET | `/api/inventory/me/assets/{id}` | One current assignment of the authenticated account | GET | get_asset |
| inventory | POST | `/api/inventory/options` | Create asset type, user flag or transfer recipient | write | save_inventory_option |
| inventory | DELETE | `/api/inventory/options/{id}` | Delete an unused asset type in the specified register | write | delete_asset_type |
| inventory | PUT | `/api/inventory/options/{id}` | Replace asset type, user flag or transfer recipient | write | save_inventory_option |
| inventory | PUT | `/api/inventory/people/{userId}/flags/{flagId}` | Toggle an active flag for a visible account | write | set_user_flag |
| inventory | GET | `/api/inventory/subscriptions` | List internal subscriptions and perpetual licenses | GET | list_subscriptions, search_records, export_records |
| inventory | POST | `/api/inventory/subscriptions` | Create internal subscription | write | save_subscription |
| inventory | PUT | `/api/inventory/subscriptions/{id}` | Replace internal subscription | write | save_subscription |
| inventory | GET | `/api/inventory/types` | Page through one asset type catalog, including inactive types | GET | inventory_directory |
| invoices | GET | `/api/invoices/` | List invoices | GET | list_invoices, search_records, export_records |
| invoices | POST | `/api/invoices/` | Create invoice | write |  |
| invoices | PUT | `/api/invoices/{id}` | Update invoice | write |  |
| invoices | DELETE | `/api/invoices/{id}` | Delete invoice | write |  |
| logs | GET | `/api/logs/audit` | List system audit logs | excluded · audit |  |
| logs | GET | `/api/logs/siem/config` | Get SIEM log streaming configuration | excluded · audit |  |
| logs | PUT | `/api/logs/siem/config` | Update SIEM log streaming configuration | excluded · audit |  |
| logs | POST | `/api/logs/siem/disable` | Disable SIEM log streaming | excluded · audit |  |
| logs | POST | `/api/logs/siem/enable` | Enable SIEM log streaming | excluded · audit |  |
| logs | GET | `/api/logs/siem/status` | Get SIEM outbox and delivery status | excluded · audit |  |
| logs | POST | `/api/logs/siem/test` | Test the saved SIEM destination | excluded · audit |  |
| notifications | GET | `/api/notifications/` | Fetch notifications | GET | list_notifications |
| notifications | PUT | `/api/notifications/read-all` | Mark all notifications as read | write | mark_all_notifications_read |
| notifications | DELETE | `/api/notifications/{id}` | Delete notification | write | delete_notification |
| notifications | PUT | `/api/notifications/{id}/read` | Mark notification as read | write | mark_notification_read |
| product-packages | GET | `/api/product-packages/` | List product packages in selection order without prices | GET |  |
| product-packages | POST | `/api/product-packages/` | Create product package | write |  |
| product-packages | PUT | `/api/product-packages/{id}` | Replace product package | write |  |
| product-packages | DELETE | `/api/product-packages/{id}` | Delete product package | write |  |
| products | GET | `/api/products/` | List products | GET | search_records, export_records |
| products | POST | `/api/products/` | Create product | write |  |
| products | GET | `/api/products/internal-categories` | List internal product categories by type | GET |  |
| products | POST | `/api/products/internal-categories` | Create internal product category | write |  |
| products | PUT | `/api/products/internal-categories/{id}` | Update internal product category | write |  |
| products | DELETE | `/api/products/internal-categories/{id}` | Delete internal product category | write |  |
| products | GET | `/api/products/internal-subcategories` | List internal product subcategories | GET |  |
| products | POST | `/api/products/internal-subcategories` | Create internal product subcategory | write |  |
| products | PUT | `/api/products/internal-subcategories/{name}` | Rename internal product subcategory | write |  |
| products | DELETE | `/api/products/internal-subcategories/{name}` | Delete internal product subcategory | write |  |
| products | GET | `/api/products/internal-types` | List all product types | GET |  |
| products | POST | `/api/products/internal-types` | Create a new product type | write |  |
| products | PUT | `/api/products/internal-types/{id}` | Update a product type | write |  |
| products | DELETE | `/api/products/internal-types/{id}` | Delete a product type | write |  |
| products | PUT | `/api/products/{id}` | Update product | write |  |
| products | DELETE | `/api/products/{id}` | Delete product | write |  |
| projects | GET | `/api/projects/` | List projects | GET | list_projects, search_records, export_records |
| projects | POST | `/api/projects/` | Create project | write |  |
| projects | GET | `/api/projects/order-options` | List confirmed client orders available for project links | GET |  |
| projects | GET | `/api/projects/resales/` | List resales | GET | search_records, export_records |
| projects | POST | `/api/projects/resales/` | Create resale | write |  |
| projects | GET | `/api/projects/resales/categories` | List resale categories | GET |  |
| projects | POST | `/api/projects/resales/categories` | Create resale category | write |  |
| projects | PUT | `/api/projects/resales/categories/{id}` | Update resale category | write |  |
| projects | DELETE | `/api/projects/resales/categories/{id}` | Delete resale category | write |  |
| projects | GET | `/api/projects/resales/order-options` | List client orders and linked supplier orders available for resales | GET |  |
| projects | PUT | `/api/projects/resales/{id}` | Update resale | write |  |
| projects | DELETE | `/api/projects/resales/{id}` | Delete resale | write |  |
| projects | POST | `/api/projects/resales/{id}/activities` | Create resale activity | write |  |
| projects | PUT | `/api/projects/resales/{id}/activities/{activityId}` | Update resale activity | write |  |
| projects | DELETE | `/api/projects/resales/{id}/activities/{activityId}` | Delete resale activity | write |  |
| projects | GET | `/api/projects/ril-catalog` | List the lightweight project catalog used for RIL order codes | GET |  |
| projects | GET | `/api/projects/{id}` | Get project details | GET |  |
| projects | DELETE | `/api/projects/{id}` | Delete project | write |  |
| projects | PUT | `/api/projects/{id}` | Update project | write |  |
| projects | GET | `/api/projects/{id}/users` | Get project user assignments | GET |  |
| projects | POST | `/api/projects/{id}/users` | Update project user assignments | write |  |
| projects | GET | `/api/projects/{projectId}/rules` | List project rules | GET |  |
| projects | POST | `/api/projects/{projectId}/rules` | Create project rule | write |  |
| projects | GET | `/api/projects/{projectId}/rules/recipients` | List project rule recipient options | GET |  |
| projects | PUT | `/api/projects/{projectId}/rules/{ruleId}` | Update project rule | write |  |
| projects | DELETE | `/api/projects/{projectId}/rules/{ruleId}` | Delete project rule | write |  |
| reports | POST | `/api/reports/ai-reporting/chat` | Send a message to AI Reporting and store history | write |  |
| reports | POST | `/api/reports/ai-reporting/chat/edit-stream` | Edit a user message and regenerate the assistant response via streaming | excluded · stream |  |
| reports | POST | `/api/reports/ai-reporting/chat/stream` | Send a message to AI Reporting and stream progress | excluded · stream |  |
| reports | GET | `/api/reports/ai-reporting/sessions` | List AI Reporting chat sessions for the current user | GET |  |
| reports | POST | `/api/reports/ai-reporting/sessions` | Create a new AI Reporting chat session | write |  |
| reports | PATCH | `/api/reports/ai-reporting/sessions/{id}` | Rename an AI Reporting chat session | write |  |
| reports | POST | `/api/reports/ai-reporting/sessions/{id}/archive` | Archive an AI Reporting session | write |  |
| reports | GET | `/api/reports/ai-reporting/sessions/{id}/messages` | List messages for an AI Reporting session | GET |  |
| reports | POST | `/api/reports/time-report/export.csv` | Export a complete grouped time entry report as CSV | query POST | time_report |
| reports | POST | `/api/reports/time-report/generate` | Generate a grouped time entry report | query POST | time_report |
| reports | GET | `/api/reports/time-report/options` | List time report filter options in the caller scope | GET |  |
| revision-code-template | GET | `/api/revision-code-template/` | Get the revision code template | GET |  |
| revision-code-template | PUT | `/api/revision-code-template/` | Update the revision code template | write |  |
| ril-drafts | GET | `/api/ril-drafts/{monthKey}` | Get RIL draft for a month | GET |  |
| ril-drafts | PUT | `/api/ril-drafts/{monthKey}` | Save RIL draft for a month | write |  |
| ril-drafts | DELETE | `/api/ril-drafts/{monthKey}` | Delete RIL draft for a month | write |  |
| roles | GET | `/api/roles/` | List roles | excluded · identity |  |
| roles | POST | `/api/roles/` | Create role | excluded · identity |  |
| roles | PUT | `/api/roles/{id}` | Rename role | excluded · identity |  |
| roles | DELETE | `/api/roles/{id}` | Delete role | excluded · identity |  |
| roles | PUT | `/api/roles/{id}/permissions` | Update role permissions | excluded · identity |  |
| sales | GET | `/api/sales/client-offers/` | List client offers | GET | list_offers, search_records, export_records |
| sales | POST | `/api/sales/client-offers/` | Create client offer | write |  |
| sales | PUT | `/api/sales/client-offers/{id}` | Update client offer | write |  |
| sales | DELETE | `/api/sales/client-offers/{id}` | Delete client offer | write |  |
| sales | POST | `/api/sales/client-offers/{id}/revert-to-draft` | Revert a terminal client offer to draft | write |  |
| sales | GET | `/api/sales/client-offers/{id}/revisions` | List client_offer revisions | GET |  |
| sales | GET | `/api/sales/client-offers/{id}/revisions/{revisionId}` | Get a client_offer revision | GET |  |
| sales | PATCH | `/api/sales/client-offers/{id}/revisions/{revisionId}` | Update a client_offer revision title | write |  |
| sales | POST | `/api/sales/client-offers/{id}/revisions/{revisionId}/restore` | Restore a client_offer revision into draft | write |  |
| sales | GET | `/api/sales/client-offers/{id}/versions` | List versions for a client offer | GET |  |
| sales | GET | `/api/sales/client-offers/{id}/versions/{versionId}` | Get a single client offer version | GET |  |
| sales | POST | `/api/sales/client-offers/{id}/versions/{versionId}/restore` | Restore a client offer to a prior version | write |  |
| sales | GET | `/api/sales/client-quotes/` | List client quotes | GET | list_quotes, search_records, export_records |
| sales | POST | `/api/sales/client-quotes/` | Create client quote | write |  |
| sales | PUT | `/api/sales/client-quotes/{id}` | Update client quote | write |  |
| sales | DELETE | `/api/sales/client-quotes/{id}` | Delete client quote | write |  |
| sales | POST | `/api/sales/client-quotes/{id}/promote` | Promote a quote candidate to a customer offer | write |  |
| sales | POST | `/api/sales/client-quotes/{id}/promotion/rollback` | Roll back a promoted candidate while the offer is still draft | write |  |
| sales | GET | `/api/sales/client-quotes/{id}/revisions` | List client_quote revisions | GET |  |
| sales | GET | `/api/sales/client-quotes/{id}/revisions/{revisionId}` | Get a client_quote revision | GET |  |
| sales | PATCH | `/api/sales/client-quotes/{id}/revisions/{revisionId}` | Update a client_quote revision title | write |  |
| sales | POST | `/api/sales/client-quotes/{id}/revisions/{revisionId}/restore` | Restore a client_quote revision into draft | write |  |
| sales | GET | `/api/sales/client-quotes/{id}/versions` | List versions for a client quote | GET |  |
| sales | GET | `/api/sales/client-quotes/{id}/versions/{versionId}` | Get a single client quote version | GET |  |
| sales | POST | `/api/sales/client-quotes/{id}/versions/{versionId}/restore` | Restore a client quote to a prior version | write |  |
| sales | GET | `/api/sales/quote-communication-channels/` | List quote communication channels | GET |  |
| sales | POST | `/api/sales/quote-communication-channels/` | Create quote communication channel | write |  |
| sales | PUT | `/api/sales/quote-communication-channels/{id}` | Update quote communication channel | write |  |
| sales | DELETE | `/api/sales/quote-communication-channels/{id}` | Delete quote communication channel | write |  |
| sales | GET | `/api/sales/supplier-quotes/` | List supplier quotes | GET | list_quotes, search_records, export_records |
| sales | POST | `/api/sales/supplier-quotes/` | Create supplier quote | write |  |
| sales | PUT | `/api/sales/supplier-quotes/{id}` | Update supplier quote | write |  |
| sales | DELETE | `/api/sales/supplier-quotes/{id}` | Delete supplier quote | write |  |
| sales | GET | `/api/sales/supplier-quotes/{id}/attachments` | List attachments for a supplier quote | GET |  |
| sales | POST | `/api/sales/supplier-quotes/{id}/attachments` | Upload an attachment to a supplier quote | multipart | upload_supplier_quote_attachment |
| sales | DELETE | `/api/sales/supplier-quotes/{id}/attachments/{attachmentId}` | Delete a supplier-quote attachment | write |  |
| sales | GET | `/api/sales/supplier-quotes/{id}/attachments/{attachmentId}/download` | Download a supplier-quote attachment | GET | download_supplier_quote_attachment |
| sales | GET | `/api/sales/supplier-quotes/{id}/revisions` | List supplier_quote revisions | GET |  |
| sales | GET | `/api/sales/supplier-quotes/{id}/revisions/{revisionId}` | Get a supplier_quote revision | GET |  |
| sales | PATCH | `/api/sales/supplier-quotes/{id}/revisions/{revisionId}` | Update a supplier_quote revision title | write |  |
| sales | POST | `/api/sales/supplier-quotes/{id}/revisions/{revisionId}/restore` | Restore a supplier_quote revision into draft | write |  |
| sales | GET | `/api/sales/supplier-quotes/{id}/versions` | List versions for a supplier quote | GET |  |
| sales | GET | `/api/sales/supplier-quotes/{id}/versions/{versionId}` | Get a single supplier quote version | GET |  |
| sales | POST | `/api/sales/supplier-quotes/{id}/versions/{versionId}/restore` | Restore a supplier quote to a prior version | write |  |
| settings | GET | `/api/settings/` | Get current user settings | GET |  |
| settings | PUT | `/api/settings/` | Update settings | write |  |
| settings | GET | `/api/settings/mcp-tokens` | List current user MCP tokens (session-only) | excluded · session |  |
| settings | POST | `/api/settings/mcp-tokens` | Create current user MCP token (session-only) | excluded · session |  |
| settings | DELETE | `/api/settings/mcp-tokens/{id}` | Revoke current user MCP token (session-only) | excluded · session |  |
| settings | GET | `/api/settings/personal-access-token` | Get current user personal access token metadata (session-only) | excluded · session |  |
| settings | POST | `/api/settings/personal-access-token/renew` | Renew current user personal access token (session-only) | excluded · session |  |
| suppliers | GET | `/api/suppliers/` | List suppliers | GET | list_suppliers, search_records, export_records |
| suppliers | POST | `/api/suppliers/` | Create supplier | write | save_crm_record |
| suppliers | POST | `/api/suppliers/bulk` | Create multiple suppliers with per-row results | write | import_crm |
| suppliers | PUT | `/api/suppliers/{id}` | Update supplier | write | save_crm_record |
| suppliers | DELETE | `/api/suppliers/{id}` | Delete supplier | write | delete_crm_record |
| tasks | GET | `/api/tasks/` | List tasks | GET | list_tasks, search_records, export_records |
| tasks | POST | `/api/tasks/` | Create task | write |  |
| tasks | GET | `/api/tasks/hours` | Get total logged hours per task for a project | GET |  |
| tasks | GET | `/api/tasks/hours/batch` | Get total logged hours per task for multiple projects | GET |  |
| tasks | PUT | `/api/tasks/{id}` | Update task | write |  |
| tasks | DELETE | `/api/tasks/{id}` | Delete task | write |  |
| tasks | GET | `/api/tasks/{id}/users` | Get task user assignments | GET |  |
| tasks | POST | `/api/tasks/{id}/users` | Update task user assignments | write |  |
| tasks | PUT | `/api/tasks/{id}/users/{userId}` | Add one user to a task | write |  |
| users | GET | `/api/users/` | List users | GET | get_users_hierarchy |
| users | POST | `/api/users/` | Create user | excluded · identity |  |
| users | GET | `/api/users/responsible-options` | List responsible user options | GET |  |
| users | DELETE | `/api/users/{id}` | Delete user | excluded · identity |  |
| users | PUT | `/api/users/{id}` | Update user | excluded · identity |  |
| users | GET | `/api/users/{id}/assignments` | Get user assignments | GET |  |
| users | POST | `/api/users/{id}/assignments` | Update user assignments | write |  |
| users | GET | `/api/users/{id}/hourly-cost-periods` | List hourly cost periods for a user | GET | get_users_hierarchy |
| users | GET | `/api/users/{id}/roles` | Get user roles | excluded · identity |  |
| users | PUT | `/api/users/{id}/roles` | Update user roles | excluded · identity |  |
| users | GET | `/api/users/{id}/tracker-catalogs` | Get tracker catalogs for user | GET |  |
| v2 | GET | `/api/v2/product-packages/` | List product packages in selection order without prices | GET | search_records, export_records |
| v2 | POST | `/api/v2/product-packages/` | Create product package | write |  |
| v2 | PUT | `/api/v2/product-packages/{id}` | Replace product package | write |  |
| v2 | DELETE | `/api/v2/product-packages/{id}` | Delete product package | write |  |
| views | GET | `/api/views/` | List saved views (own + shared) for a scope | GET |  |
| views | POST | `/api/views/` | Create a saved view | write |  |
| views | GET | `/api/views/directory` | List users for the share picker | GET |  |
| views | PUT | `/api/views/{id}` | Update a saved view | write |  |
| views | DELETE | `/api/views/{id}` | Delete a saved view | write |  |
| views | PUT | `/api/views/{id}/default` | Set or clear my default table view | write |  |
| views | GET | `/api/views/{id}/shares` | List shares for a saved view | GET |  |
| views | PUT | `/api/views/{id}/shares` | Replace shares for a saved view | write |  |
| webhooks | GET | `/api/webhooks/` | List webhook targets | excluded · webhook |  |
| webhooks | POST | `/api/webhooks/` | Create a webhook target | excluded · webhook |  |
| webhooks | GET | `/api/webhooks/{id}` | Get a webhook target by id | excluded · webhook |  |
| webhooks | PUT | `/api/webhooks/{id}` | Update a webhook target | excluded · webhook |  |
| webhooks | DELETE | `/api/webhooks/{id}` | Delete a webhook target | excluded · webhook |  |
| work-units | GET | `/api/work-units/` | List work units | GET | get_users_hierarchy, search_records, export_records |
| work-units | POST | `/api/work-units/` | Create work unit | write |  |
| work-units | PUT | `/api/work-units/{id}` | Update work unit | write |  |
| work-units | DELETE | `/api/work-units/{id}` | Delete work unit | write |  |
| work-units | GET | `/api/work-units/{id}/users` | Get users in work unit | GET |  |
| work-units | POST | `/api/work-units/{id}/users` | Update work unit users | write |  |
