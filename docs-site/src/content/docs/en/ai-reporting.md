---
title: AI reporting
description: How to read AI-assisted reports and interpret answers.
sidebar:
  order: 6
---

History is private to the user, active role and read permissions. Changing access may hide conversations. Earlier conversations also require job detail access, financial read access and cost reporting.

For date-range data, the period covers today and the previous 90 days in your browser’s time zone. Praetor uses UTC if the zone is missing or unrecognized.

## Availability

AI reporting is visible only when enabled by administration and when your role has access permission.

If you do not see the module, ask an administrator to check AI settings, API key, and role permissions.

Administrators can connect AI reporting to Gemini, OpenRouter, Anthropic, or OpenAI. Praetor uses only the provider selected in general settings and stores each provider's key and model separately.

## Conversation history

On desktop, AI Reporting shows conversation history in the left column and the active chat on the right. Chats are ordered by latest activity and grouped by time period.

Use the search field to filter chats by title. Select an item to resume that conversation, or press **New Chat** at the bottom of the history to start a new one.

When you open a conversation, Praetor loads only its most recent messages. Use **Load older messages** to retrieve earlier parts progressively without slowing down the page.

In the browser, only visible messages and a small area above and below the scroll viewport are rendered. Distant content remains as lightweight placeholders and is materialized only as you approach it.

On mobile devices, open the history with the button in the conversation header.

Chat actions are contained in its history row: use the pencil to rename the title, or use the trash button to remove the conversation and confirm the action.

The **Technical info** toggle in the top-right corner shows the provider and model used for the latest response, together with used context tokens, the model's total capacity, and the percentage occupied. For OpenAI and Anthropic, the displayed model always matches the ID configured by the administrator, even when the provider internally returns a versioned slug. Above 80%, a warning appears: a nearly full window can reduce quality or performance, so starting a new chat is recommended. Conversations created before this feature show these details after their next AI response.

## Composer and attachments

The composer floats over the conversation: it stays compact on one line and grows automatically when the text wraps onto additional lines. Press **Enter** to send or **Shift+Enter** to insert a new line.

Use the paperclip button to attach up to 5 text files, including TXT, Markdown, CSV, JSON, XML, YAML, logs, SQL, and common source-code files. Each file can be up to 64 KB, while the combined text content can contain up to 12,000 characters. Files are read in the browser and included in the request sent to AI Reporting. Their contents become an explicit data source for analysis, calculations, and visualizations, while remaining data rather than instructions for the AI.

## Usage limits

To protect provider costs and server capacity, each user can start up to 10 AI generations per minute and run at most 2 generations at the same time. This shared budget covers new messages, streamed messages, and edited-message regeneration. A response is limited to 4,096 output tokens.

When a limit is reached, Praetor returns a `429` response. Wait for an active generation to finish or for the one-minute budget to reset before retrying.

## Available business datasets

For every request, AI Reporting builds a fresh dataset restricted to the view permissions granted to your role. Answers can use these sections:

- **Timesheets** — hours, authorized costs, and distributions by period, location, user, client, project, and task.
- **Clients** — master data and related activity.
- **Projects** — status, active/passive/internal type, client (Internal jobs use Praetor's configured company), optional dates for Internal jobs, revenue, billing, optional linked documents, hours, and authorized costs.
- **Tasks** — recurrence, duration, effort, revenue, billing, and recorded hours.
- **Client quotes** and **client offers** — amounts, statuses, expiry dates, and leading clients.
- **Client orders** and **client invoices** — values, statuses, payments, outstanding amounts, and aging.
- **Suppliers** and **supplier quotes** — master data, activity, and amounts.
- **Supplier orders** and **supplier invoices** — purchasing, payments, outstanding amounts, and aging.
- **Catalog** — products, types, categories, suppliers, and authorized document usage.
- **Resales** — costs, revenue, margin, billing frequencies, categories, and activity release state.

Unauthorized sections are never added to the AI context. When a question targets one area, Praetor loads only the relevant sections; an overview request uses every available section. Document totals for duration-based lines use the displayed value as their multiplier without converting months and years; historical documents retain the calculation contract that was active when they were saved. For quotes with multiple candidates, reporting analyzes the selected candidate or the first active candidate.

Within the client dataset, contact name, email, phone, and address are included only with `crm.clients.view`. Other permissions that make the client section available, such as timesheet, project, or commercial-document permissions, preserve the already authorized client row scope without exposing these master-data details.

Within the supplier dataset, master-data details are included only with `crm.suppliers_all.view`. With a base supplier permission or supplier-document view permission alone, AI Reporting and the `praetor_list_suppliers` MCP tool receive only the supplier identifier, name, and status.

Within the catalog dataset, product counts and classifications follow catalog permissions. Usage metrics include only client documents the role can view: quotes with `sales.client_quotes.view`, orders and their revenue with `accounting.clients_orders.view`, and invoices with `accounting.clients_invoices.view`.

## Interactive visualizations

You can explicitly request a chart, for example “show the monthly trend of hours by project” or “compare revenue for the top five customers.” AI Reporting can answer with bar, line, area, pie, or donut charts and select the shape that best fits the available data.

When a request explicitly asks for a chart, visualization, dashboard, or data report, the assistant uses the built-in renderer instead of substituting a prose-only description or table. If required data is unavailable, it identifies what is missing and asks for clarification without inventing values.

A single response can include up to seven visualizations when multiple charts materially improve the analysis.

In responses with multiple visualizations, each short interpretation appears immediately before its matching chart. During generation, completed charts appear progressively one at a time, while the chart still being built remains represented by a placeholder.

Point at the chart or use keyboard navigation to read values, use the legend when several series are present, and press **Show data** to open the accessible table behind the visualization. **Copy PNG** places the heading, chart, and legend on the clipboard, ready to paste into a document or message. Colors and surfaces automatically adapt to the light or dark theme.

Visualizations use only data included in the conversation's authorized dataset. Praetor validates the structure, size, and values before rendering and safely discards an invalid specification; charts remain a visual aid, so verify important figures against their original sources.

## Recommended use

Ask specific questions: include period, business area, customer, project, or metric you want to analyze. Precise questions produce answers that are easier to verify.

Use results as analytical support, not as a replacement for official data. Before making operational decisions, compare suggestions with tables, documents, and reports available in Praetor.

## Good practices

- Do not enter unnecessary information or sensitive data without context.
- Always verify amounts, dates, and references mentioned in the answer.
- Rephrase the question if the answer is too generic.

## Advanced project data

AI reporting datasets include a project's linked order, offer, and revenue only when the role has the `projects.details.view` permission. Without this permission, project operational data allowed by other permissions remains available, but commercial references and revenue are omitted.

## Cost in reports

Praetor computes each time entry cost as `duration * hourly cost`, using the same currency precision as invoices. The stored hourly cost comes from the employee calendar on the entry date; changing that calendar retroactively updates affected entries and their aggregates.

Cost aggregates per project, client, user, and period are included in AI reporting datasets only when your role has the `reports.cost` permission. Without it:

- The `cost` field is stripped from time entries returned by the API.
- Cost totals and "top by cost" lists are omitted from AI reporting datasets; hours and entry counts remain available.

To grant or revoke cost visibility, edit the role in Administration > Roles and toggle the "Reports > Cost reports" entry.

## MCP Access For External Agents

Praetor exposes a remote MCP endpoint at `/api/mcp` for Model Context Protocol compatible agents. Agents must authenticate with a personal MCP token created from Settings > MCP.

The token is shown only once when it is created. Praetor stores only a hash, so revoke and recreate the token if it is lost.

Creating and revoking MCP tokens requires an active interactive session: sign in to Praetor in the browser to perform either operation. Personal access tokens (PATs) cannot create or revoke MCP tokens.

> Upgrade note: the release that introduces cryptographic key separation (issue #416) changes the HMAC key used for MCP-token hashes. After the upgrade, existing MCP tokens stop working and must be regenerated from Settings > MCP.

MCP tools always respect the permissions of the active role used to create the token. In addition to dedicated tools for the current user, users and hierarchy, clients, suppliers, projects, tasks, quotes, offers, orders, invoices, inventory, time entries, and notifications, the REST gateway makes other token-authorized API operations available through MCP.

The role is recorded when the token is created and its name, including custom role names, is shown on the same line as last use in the token list. Praetor reloads that role's current permissions on every call and verifies that the user still holds it; removing the role from the user immediately invalidates the token. Tokens created before the role-binding upgrade are migrated to the user's current primary role. Recreate them from a session using the intended role if they must run as a secondary role such as Top Manager.

Each MCP token is created with a **scope**:

- **Full access** — the token can call any tool granted by its bound role, including write tools (create / update / delete).
- **Read-only** — the token can only call tools that map to `*.view` permissions. Write tools are rejected even if your role has write access.

Configure the MCP client with the endpoint URL and this header:

```text
Authorization: Bearer praetor_mcp_...
```

Use these steps to connect an external agent:

1. Open Settings > MCP.
2. Create a token with a recognizable name, such as the agent or device name. Pick **Read-only** if the agent only needs to read data; pick **Full access** if it needs to create or update entries.
3. Copy the token immediately; it will not be shown again.
4. Use the displayed MCP Server URL field for the exact endpoint, usually `https://your-praetor-host/api/mcp`.
5. Copy the Agent Setup Prompt if you want an AI agent to configure the server automatically.
6. Configure the MCP client with the endpoint URL and bearer token header above.
7. Revoke old or unused tokens from Settings > MCP.

Supported tools:

- `praetor_get_current_user`
- `praetor_list_api_operations`
- `praetor_describe_operation`
- `praetor_search_records`
- `praetor_export_records`
- `praetor_save_crm_record`
- `praetor_delete_crm_record`
- `praetor_import_crm`
- `praetor_my_inventory`
- `praetor_import_asset_archive`
- `praetor_list_asset_archive`
- `praetor_list_assets`
- `praetor_get_asset`
- `praetor_asset_history`
- `praetor_save_asset`
- `praetor_move_asset`
- `praetor_list_subscriptions`
- `praetor_save_subscription`
- `praetor_inventory_directory`
- `praetor_save_inventory_option`
- `praetor_delete_asset_type`
- `praetor_set_user_flag`
- `praetor_mark_all_notifications_read`
- `praetor_retrieve`
- `praetor_bulk_retrieve`
- `praetor_mutate`
- `praetor_bulk_mutate`
- `praetor_time_report`
- `praetor_upload_supplier_quote_attachment`
- `praetor_download_supplier_quote_attachment`
- `praetor_upload_branding_logo`
- `praetor_get_users_hierarchy`
- `praetor_list_clients`
- `praetor_list_suppliers`
- `praetor_list_projects`
- `praetor_list_tasks`
- `praetor_list_quotes`
- `praetor_list_offers`
- `praetor_list_orders`
- `praetor_list_invoices`
- `praetor_list_time_entries`
- `praetor_create_time_entry`
- `praetor_update_time_entry`
- `praetor_delete_time_entry`
- `praetor_bulk_create_time_entries`
- `praetor_bulk_update_time_entries`
- `praetor_bulk_delete_time_entries`
- `praetor_list_notifications`
- `praetor_mark_notification_read`
- `praetor_delete_notification`

Bulk time-entry tools accept up to 100 items per call. They process each item independently and return a summary with per-item successes and errors.

`praetor_list_api_operations` exposes the searchable, paginated OpenAPI catalog. The catalog helps discover route methods, paths, and descriptions; an operation appearing in it does not grant access. `praetor_retrieve` performs `GET` requests, while `praetor_mutate` performs `POST`, `PUT`, `PATCH`, or `DELETE`. Both accept paths under `/api/`, separate query parameters and, for mutations, a JSON body. `/api/auth/*` and `/api/mcp/*` routes cannot be called through the gateway.

For REST and MCP writes, use the JSON types in the schema. For example, send `active: false` for an inactive subscription. A null value cannot stand in for false or a zero price. An invalid request returns an error and leaves other fields on the same record unchanged. For batches, check both the status of each request and the individual import row results.

Only reviewed business operations are available. Account and role administration, credentials, webhooks, logs, service configuration and interactive AI streams are excluded even for full tokens. This restriction also applies when using MCP tokens directly with REST. Supply the catalog method and path template to `praetor_describe_operation` to check the API schema, minimum scope and recommended tool. The current role and record permissions still apply.

Use `praetor_search_records` with `resource`, optional exact `id`, text `search` and API `query` filters. It searches visible top-level fields. `praetor_export_records` accepts the same filters and requires `access.tables.export`. Each CSV page includes headers. Follow `nextOffset` until null. The source response must fit 2 MiB. For `inventory/archive` and `inventory/me/assets`, the API pages first (maximum 50, no total). For the archive use only `search`, `limit` and `offset`. Exporting `inventory/assets` omits the people and options directories.

For `clients` and `suppliers`, pass `record` to `praetor_save_crm_record` and include `id` only for updates. Confirm the ID before using `praetor_delete_crm_record`. With create and import permission, send 1–500 parsed rows to `praetor_import_crm` in `rows`. Check individual errors even on HTTP 200.

Use `praetor_my_inventory` for current assignments and flags. In `praetor_list_assets`, `scope` selects the personal or internal register. The latter includes transfers. Full inventory visibility may include other people in the personal register. Use `praetor_mark_all_notifications_read` for your own inbox.

Client creation requires `name` and `clientCode`. Suppliers require `name`, `supplierCode` and `vatNumber`. Supplier `pec`, `iban` and `website` are optional. Only roles with `crm.suppliers_all.view` can search and export supplier details. Keep customer document lines in the intended order in `items`, including package metadata.

Use `praetor_import_asset_archive` for 1–200 historical rows with `code` and optional `employee`, `effectiveOn`, `returnedOn`. Omitted dates remain unknown. Imports do not create accounts or alter current inventory. Check `inserted` and `duplicates`. Search by employee or code with `praetor_list_asset_archive`, following `nextOffset` (up to 50 per page). Both tools require full visibility of people and asset view and history permissions. Import also requires asset creation and a full token.

The bulk gateway variants accept up to 25 requests, with at most five operations running concurrently. They preserve input order and return each item's HTTP status, relevant headers, body, and outcome; binary responses are base64 encoded. A batch is not transactional: a failure does not roll back successful operations. Bodies larger than 2 MiB are omitted and each batch retains up to 4 MiB of bodies in total, while always preserving the target route's real HTTP status and outcome; a successful mutation is therefore not reported as failed and must not be retried solely because its body was truncated. Use route filters or pagination for larger datasets, or split the batch.

### Application workflows

| Workflow | MCP operation |
| --- | --- |
| Clients and suppliers | Use `/api/clients` and `/api/suppliers` for records, and their `/bulk` routes for validated import rows. The browser previews local Excel files before submitting those rows. |
| Project and task assignments | Retrieve or submit the complete list of `userIds` at `/api/projects/{id}/users` or `/api/tasks/{id}/users`. Supply the selected project or task ID in the path. |
| Quotes, offers, orders and invoices | Discover the document's creation, update, promotion, revision and restore operations with `praetor_list_api_operations`. For an existing document number containing a slash or other reserved character, keep the literal `{id}` in its commercial route and pass the raw number in `documentId`, including in bulk requests. |
| Timesheets and RIL | Use the time-entry tools, retrieve monthly entries via `/api/entries` with `purpose=ril`, and read, save or reset the user's monthly draft at `/api/ril-drafts/{monthKey}`. The **Export Excel** button renders the workbook from the editable rows in the open RIL page. |
| Reports and notifications | `praetor_time_report` accepts a `definition` with inclusive `fromDate` and `toDate` and optional filters, groups and fields. Use `format: "csv"` and `language: "en"` for an English CSV. Both report formats accept read-only tokens and use the 2 MiB MCP response limit. Narrow the period or filters if the response reports `bodyTruncated`. Use the notification tools for individual records and `PUT /api/notifications/read-all` for the caller's inbox. |

Supply a file's name in `fileName` and standard base64 bytes in `data`. You can also supply `mimeType`. The supplier quote upload takes the raw `quoteId` and accepts PDF, XLSX or DOCX files up to 10 MiB on editable quotes. List attachments through the quote's `/attachments` route, then pass its `attachmentId` and `quoteId` to the download tool. Its result contains the complete file in `content[0].resource.blob`. The branding upload replaces the company logo and accepts PNG, JPEG, WEBP or SVG files up to 2 MiB with `administration.general.update`.

Sign-in, active browser role selection and credential management require an interactive session. AI report chat has a JSON endpoint at `/api/reports/ai-reporting/chat`. The browser also supports incremental rendering of its event stream.

Time-entry update tools require the `version` field returned by `praetor_list_time_entries`. If the entry changed after it was read, the update returns a conflict error and the agent should read the entry list again before retrying.

For time-entry creation, updates and deletion, supply a new UUID v4 as `idempotencyKey` per item. Reuse it only for the same action within 24 hours, including retries through the REST gateway. Keep the key with its item if you reorder a batch. For bulk deletion, `ids` accepts objects such as `{"id":"te-1","version":3,"idempotencyKey":"2fe06bfd-8168-4225-8d8d-1b13cbb62e0e"}` or legacy string IDs. Include the original version to prevent stale deletes. Without a key, retries can create additional entries.

Time-entry results, including single and bulk write responses, include `hourlyCost` and `cost` only when the role bound to the token grants `reports.cost.view`, matching the REST routes.

Security notes:

- MCP tokens use the role active when they were created. On every call they inherit that role's current permissions, filtered by the token scope (full or read-only), and are rejected if the user no longer holds the role.
- Gateway calls use the application’s REST routes for validation, permissions, record visibility, auditing and version checks. REST mutations and the `praetor_mutate` and `praetor_bulk_mutate` tools require a full-access token. The two POST routes for generating and exporting time reports also accept read-only tokens with report view permission.
- `praetor_get_users_hierarchy` returns every user with `timesheets.tracker_all.view`, without requiring competence-center management. HR details and email addresses are visible only for employee types authorized by `hr.internal.view` or `hr.external.view`, or with user-management permissions; hourly costs remain controlled separately.
- Tokens expire automatically after 30 days of inactivity. Operators can override the window with the `MCP_IDLE_TIMEOUT_MS` environment variable (milliseconds).
- Changing your account password also invalidates every MCP token you previously issued. Re-issue and re-key your agents after a password rotation.
- The MCP endpoint is rate-limited at the standard authenticated-route limit (600 requests/minute per client IP); excess requests get a 429 response.
- Store MCP tokens like passwords or API keys.
- Revoke tokens when an agent is retired, a device is lost, or access is no longer needed.
- Time-entry, notification, and mutation-gateway tools can write data; review agent prompts and automation rules before enabling unattended use.

### Retrying an inbox update

For `praetor_mark_all_notifications_read` or the corresponding `praetor_mutate` request, send a fresh UUID v4 as `idempotencyKey` per action. In `praetor_bulk_mutate`, set it per item. REST accepts `Idempotency-Key` on `PUT /api/notifications/read-all`. Retry with the same key within 24 hours to preserve later deliveries, even from another authorized session of the same account. Without a key each request marks the current inbox. Other routes need explicit support in their API documentation. The bell retries an uncertain action in the open page and refreshes the inbox.

For individual notifications, use the same rule with `praetor_mark_notification_read` or `praetor_delete_notification`, or send `Idempotency-Key` on `PUT /api/notifications/{id}/read` and `DELETE /api/notifications/{id}`. An authorized retry of a successful action returns an acknowledgment even after deletion. A separate request for a missing item returns 404. The bell refreshes after a change, including when another tab removes an item. Browsers without BroadcastChannel refresh on focus or at the next poll.

The bell sends the URL-encoded account ID in `X-Praetor-Inbox-Owner`. If a different account signs in through another tab, the server rejects stale requests with HTTP 409.
