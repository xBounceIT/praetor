# Praetor · Action grants

The shared catalog in `server/utils/actionCatalog.ts` defines all supported identifiers. Each row is an independent explicit selection. The last column records the one-time expansion from the initial schema, in `0003_granular_actions.sql`. Any existing grant keeps its identifier. The migration does not delete data or reapply defaults when roles are read or edited.

- **Same ID** retains the exact grant, including any existing restrictions on the record, owner, account or operation. Unknown keys never authorize a request.
- `timesheets.recurring.update`, `crm.suppliers.update` and `crm.suppliers.delete` are retained for compatibility only. Supplier writes still require their global action. Reading personal preferences is intrinsic to an authenticated session. API and frontend documentation permissions control in-app navigation to public documentation.
- **Account** retains operations previously available to all authenticated users. Token issue and rotation require a browser session. Revocation of personal tokens stays available. New custom roles receive no implicit MCP or export authority.
- **Admin** is locked. Administration grants for Admin and personal notifications are computed by the server. Existing explicit administrative actions keep their earlier prerequisites. Non-admin roles still cannot be given administrative grants in the role editor. A selected business role does not inherit another role's permissions. Work unit administration stays with Top Manager. The terminal offer reset remains reserved to Admin and Top Manager under the existing role check.
- **Financial reader** means Admin, system Manager and Top Manager, or an existing role holding `reports.cost.view` or any of `projects.resales.view/create/update`. **Financial writer** also needs an existing create or update grant on projects, tasks or resales. An assigned project, a task or advanced details alone never qualify. Review custom roles with project access before rollout. Their previous incidental visibility of revenue is intentionally removed. A role that only deleted resales also needs an explicit financial reader grant. Admin receives no new business scope.
- **+** means all listed groups must hold. **/** separates alternatives. A matching `_all` operation can satisfy the same scoped operation, without the reverse implication. Own and other employee hourly costs remain independent. The dependency column explains additional checks, never automatic grants. Endpoint-specific guards still apply.
- MCP read-only tokens retain only read operations. Full tokens are constrained by current grants, record checks and the MCP route allowlist. Bulk requires an additional grant. A dedicated CSV endpoint checks export independently. Local table and spreadsheet exports can be hidden but visible data can always be copied.
- Economic access is enforced at the project and task projection, on write responses, linked resales, rule operands and reports. Reporting costs require both financial read and cost reporting. Independent HR and accounting grants still expose their own underlying business data. Restrict these independently if the same user must not infer amounts from those sources.
- AI conversation access is scoped to the owner, active role and set of readable actions. Earlier sessions are retained and visible to their owner only with cost, economics and project detail access. A change of permissions can hide prior sessions until the original access is restored. Content already sent to clients, saved documents, free text, and existing webhooks are outside retroactive revocation.

## Actions

| ID | Operation | Additional grants | Original grants |
| --- | --- | --- | --- |
| `timesheets.expired_projects.create` | Expired Projects · Log time after the project end date | — | Same ID |
| `timesheets.recurring.view` | Recurring · View recurring entries | — | Same ID |
| `timesheets.recurring.create` | Recurring · Generate recurring entries | — | Same ID |
| `timesheets.recurring.update` | Recurring · Edit recurring entries | — | Same ID |
| `timesheets.recurring.delete` | Recurring · Remove recurring placeholders | — | Same ID |
| `timesheets.ril.view` | RIL · Read RIL records and drafts | — | Same ID |
| `timesheets.ril.save` | RIL · Save a RIL draft | `timesheets.ril.view` | `timesheets.ril.view` |
| `timesheets.ril.discard` | RIL · Discard a RIL draft | `timesheets.ril.view` | `timesheets.ril.view` |
| `timesheets.tracker.view` | Time entries · View own time entries | — | Same ID |
| `timesheets.tracker.create` | Time entries · Log hours on own tasks | — | Same ID |
| `timesheets.tracker.update` | Time entries · Edit own time entries | — | Same ID |
| `timesheets.tracker.delete` | Time entries · Remove own time entries | — | Same ID |
| `timesheets.tracker.bulk_delete` | Time entries · Bulk delete entries within the permitted scope | `timesheets.tracker.delete` / `timesheets.recurring.delete` | `timesheets.tracker.delete` / `timesheets.recurring.delete` |
| `timesheets.tracker_all.view` | Tracker (All) · View time entries for any user | — | Same ID |
| `timesheets.tracker_all.create` | Tracker (All) · Log hours on behalf of others | — | Same ID |
| `timesheets.tracker_all.update` | Tracker (All) · Edit time entries for any user | — | Same ID |
| `timesheets.tracker_all.delete` | Tracker (All) · Remove time entries for any user | — | Same ID |
| `crm.clients.view` | Clients · View assigned customers | — | Same ID |
| `crm.clients.create` | Clients · Register a customer and gain access to it | — | Same ID |
| `crm.clients.update` | Clients · Edit assigned customers | — | Same ID |
| `crm.clients.delete` | Clients · Remove assigned customers | — | Same ID |
| `crm.clients.import` | Clients · Import records in bulk | `crm.clients.create` | `crm.clients.create` |
| `crm.clients.classify` | Clients · Assign a classification to a client | `crm.clients.create` / `crm.clients.update` | `crm.clients.create` / `crm.clients.update` |
| `crm.clients.add_classification` | Clients · Add a client classification | `crm.clients.view` + `crm.clients.update` | `crm.clients.view` + `crm.clients.update` |
| `crm.clients.rename_classification` | Clients · Rename a client classification | `crm.clients.view` + `crm.clients.update` | `crm.clients.view` + `crm.clients.update` |
| `crm.clients.remove_classification` | Clients · Remove an unused client classification | `crm.clients.view` + `crm.clients.update` | `crm.clients.view` + `crm.clients.update` |
| `crm.clients.options` | Clients · Configure profile field options | `crm.clients.update` | `crm.clients.update` |
| `crm.clients_all.view` | Clients (All) · View any customer | — | Same ID |
| `crm.clients_all.create` | Clients (All) · Register a customer in the global directory | — | Same ID |
| `crm.clients_all.update` | Clients (All) · Edit any customer | — | Same ID |
| `crm.clients_all.delete` | Clients (All) · Remove any customer | — | Same ID |
| `crm.suppliers.view` | Suppliers · Use the supplier picker with names and status | — | Same ID |
| `crm.suppliers.create` | Suppliers · Register a supplier | — | Same ID |
| `crm.suppliers.update` | Suppliers · Edit suppliers | — | Same ID |
| `crm.suppliers.delete` | Suppliers · Remove suppliers | — | Same ID |
| `crm.suppliers.import` | Suppliers · Import records in bulk | `crm.suppliers.create` | `crm.suppliers.create` |
| `crm.suppliers_all.view` | Suppliers (All) · View any supplier | — | Same ID |
| `crm.suppliers_all.create` | Suppliers (All) · Register a supplier in the global directory | — | Same ID |
| `crm.suppliers_all.update` | Suppliers (All) · Edit any supplier profile and contacts | — | Same ID |
| `crm.suppliers_all.delete` | Suppliers (All) · Delete any supplier profile | — | Same ID |
| `sales.client_offers.view` | Client Offers · View customer offers | — | Same ID |
| `sales.client_offers.create` | Client Offers · Add customer offers | — | Same ID |
| `sales.client_offers.update` | Client Offers · Edit customer offers | — | Same ID |
| `sales.client_offers.delete` | Client Offers · Remove customer offers | — | Same ID |
| `sales.client_offers.history` | Client Offers · Read previous versions and revisions | `sales.client_offers.view` | `sales.client_offers.view` |
| `sales.client_offers.restore` | Client Offers · Restore a previous version | `sales.client_offers.update` | `sales.client_offers.update` |
| `sales.client_offers.retitle` | Client Offers · Rename a revision | `sales.client_offers.update` | `sales.client_offers.update` |
| `sales.client_offers.accept` | Client Offers · Accept a customer offer | `sales.client_offers.create` / `sales.client_offers.update` | `sales.client_offers.create` / `sales.client_offers.update` |
| `sales.client_offers.deny` | Client Offers · Decline a customer offer | `sales.client_offers.create` / `sales.client_offers.update` | `sales.client_offers.create` / `sales.client_offers.update` |
| `sales.client_offers.transition` | Client Offers · Change status, including reopening when allowed | `sales.client_offers.create` / `sales.client_offers.update` | `sales.client_offers.create` / `sales.client_offers.update` |
| `sales.client_quotes.view` | Client Quotes · View customer quotes | — | Same ID |
| `sales.client_quotes.create` | Client Quotes · Add customer quotes | — | Same ID |
| `sales.client_quotes.update` | Client Quotes · Edit customer quotes | — | Same ID |
| `sales.client_quotes.delete` | Client Quotes · Remove customer quotes | — | Same ID |
| `sales.client_quotes.promote` | Client Quotes · Promote a quote to an offer | `sales.client_quotes.update` + `sales.client_offers.create` | `sales.client_quotes.update` + `sales.client_offers.create` |
| `sales.client_quotes.rollback` | Client Quotes · Undo promotion and remove the offer | `sales.client_quotes.update` + `sales.client_offers.delete` | `sales.client_quotes.update` + `sales.client_offers.delete` |
| `sales.client_quotes.channels` | Client Quotes · Configure quote communication channels | `sales.client_quotes.create` / `sales.supplier_quotes.create` / `sales.client_quotes.update` / `sales.supplier_quotes.update` / `sales.client_quotes.delete` / `sales.supplier_quotes.delete` | `sales.client_quotes.create` / `sales.supplier_quotes.create` / `sales.client_quotes.update` / `sales.supplier_quotes.update` / `sales.client_quotes.delete` / `sales.supplier_quotes.delete` |
| `sales.client_quotes.history` | Client Quotes · Read previous versions and revisions | `sales.client_quotes.view` | `sales.client_quotes.view` |
| `sales.client_quotes.restore` | Client Quotes · Restore a previous version | `sales.client_quotes.update` | `sales.client_quotes.update` |
| `sales.client_quotes.retitle` | Client Quotes · Rename a revision | `sales.client_quotes.update` | `sales.client_quotes.update` |
| `sales.client_quotes.accept` | Client Quotes · Approve or confirm | `sales.client_quotes.create` / `sales.client_quotes.update` | `sales.client_quotes.create` / `sales.client_quotes.update` |
| `sales.client_quotes.deny` | Client Quotes · Decline a customer quote | `sales.client_quotes.create` / `sales.client_quotes.update` | `sales.client_quotes.create` / `sales.client_quotes.update` |
| `sales.client_quotes.transition` | Client Quotes · Change status, including reopening when allowed | `sales.client_quotes.create` / `sales.client_quotes.update` | `sales.client_quotes.create` / `sales.client_quotes.update` |
| `sales.supplier_quotes.view` | Supplier Quotes · View supplier quotes | — | Same ID |
| `sales.supplier_quotes.create` | Supplier Quotes · Add supplier quotes | — | Same ID |
| `sales.supplier_quotes.update` | Supplier Quotes · Edit supplier quotes | — | Same ID |
| `sales.supplier_quotes.delete` | Supplier Quotes · Remove supplier quotes | — | Same ID |
| `sales.supplier_quotes.upload` | Supplier Quotes · Upload attachments | `sales.supplier_quotes.update` | `sales.supplier_quotes.update` |
| `sales.supplier_quotes.download` | Supplier Quotes · Download attachments | `sales.supplier_quotes.view` | `sales.supplier_quotes.view` |
| `sales.supplier_quotes.detach` | Supplier Quotes · Remove attachments | `sales.supplier_quotes.update` | `sales.supplier_quotes.update` |
| `sales.supplier_quotes.history` | Supplier Quotes · Read previous versions and revisions | `sales.supplier_quotes.view` | `sales.supplier_quotes.view` |
| `sales.supplier_quotes.restore` | Supplier Quotes · Restore a previous version | `sales.supplier_quotes.update` | `sales.supplier_quotes.update` |
| `sales.supplier_quotes.retitle` | Supplier Quotes · Rename a revision | `sales.supplier_quotes.update` | `sales.supplier_quotes.update` |
| `catalog.internal_listing.view` | Internal Listing · View catalog products | — | Same ID |
| `catalog.internal_listing.create` | Internal Listing · Add catalog products | — | Same ID |
| `catalog.internal_listing.update` | Internal Listing · Edit catalog products | — | Same ID |
| `catalog.internal_listing.delete` | Internal Listing · Remove catalog products | — | Same ID |
| `catalog.internal_listing.view_packages` | Internal Listing · View package names, product IDs and quantities | `catalog.internal_listing.view` | 0008 · catalog view |
| `catalog.internal_listing.add_package` | Internal Listing · Create a package | catalog view + view_packages | 0008 · catalog view + create |
| `catalog.internal_listing.edit_package` | Internal Listing · Edit a package | catalog view + view_packages | 0008 · catalog view + update |
| `catalog.internal_listing.remove_package` | Internal Listing · Delete a package | catalog view + view_packages | 0008 · catalog view + delete |
| `catalog.internal_listing.classify` | Internal Listing · Manage categories, subcategories and types | `catalog.internal_listing.create` / `catalog.internal_listing.update` / `catalog.internal_listing.delete` | `catalog.internal_listing.create` / `catalog.internal_listing.update` / `catalog.internal_listing.delete` |
| `inventory.assets.view` | Assets and user flags · View inventory assets | — | Same ID |
| `inventory.assets.create` | Assets and user flags · Add inventory assets | — | Same ID |
| `inventory.assets.update` | Assets and user flags · Edit inventory assets | — | Same ID |
| `inventory.assets.history` | Assets and user flags · Review assignment history | `inventory.assets.view` | `inventory.assets.view` |
| `inventory.assets.add_type` | Assets · Add an asset type in a register | `inventory.assets.view` | `inventory.assets.view` + `inventory.catalog.update` |
| `inventory.assets.edit_type` | Assets · Rename or reactivate an asset type | `inventory.assets.view` | `inventory.assets.view` + `inventory.catalog.update` |
| `inventory.assets.remove_type` | Assets · Delete an unused asset type | `inventory.assets.view` | `inventory.assets.view` + `inventory.catalog.update` |
| `inventory.assets.flags` | Assets and user flags · Change personal flags | `inventory.assets.update` | `inventory.assets.update` |
| `inventory.catalog.update` | Flag and recipient catalog · Configure flags and transfer recipients | — | Same ID |
| `inventory.own_assets.view` | Own assigned assets and personal flags only · Inspect own assets and personal flags | — | Same ID |
| `inventory.subscriptions.view` | Subscriptions · View subscriptions | — | Same ID |
| `inventory.subscriptions.create` | Subscriptions · Add subscriptions | — | Same ID |
| `inventory.subscriptions.update` | Subscriptions · Edit subscriptions | — | Same ID |
| `accounting.clients_invoices.view` | Client Invoices · View customer invoices | — | Same ID |
| `accounting.clients_invoices.create` | Client Invoices · Add customer invoices | — | Same ID |
| `accounting.clients_invoices.update` | Client Invoices · Edit customer invoices | — | Same ID |
| `accounting.clients_invoices.delete` | Client Invoices · Remove customer invoices | — | Same ID |
| `accounting.clients_invoices.payment` | Client Invoices · Record payments | `accounting.clients_invoices.create` / `accounting.clients_invoices.update` | `accounting.clients_invoices.create` / `accounting.clients_invoices.update` |
| `accounting.clients_invoices.transition` | Client Invoices · Change status, including reopening when allowed | `accounting.clients_invoices.create` / `accounting.clients_invoices.update` | `accounting.clients_invoices.create` / `accounting.clients_invoices.update` |
| `accounting.clients_orders.view` | Client Orders · View customer orders | — | Same ID |
| `accounting.clients_orders.create` | Client Orders · Add customer orders | — | Same ID |
| `accounting.clients_orders.update` | Client Orders · Edit customer orders | — | Same ID |
| `accounting.clients_orders.delete` | Client Orders · Remove customer orders | — | Same ID |
| `accounting.clients_orders.history` | Client Orders · Read previous versions and revisions | `accounting.clients_orders.view` | `accounting.clients_orders.view` |
| `accounting.clients_orders.restore` | Client Orders · Restore a previous version | `accounting.clients_orders.update` | `accounting.clients_orders.update` |
| `accounting.clients_orders.accept` | Client Orders · Confirm a customer order | `accounting.clients_orders.create` / `accounting.clients_orders.update` | `accounting.clients_orders.create` / `accounting.clients_orders.update` |
| `accounting.clients_orders.deny` | Client Orders · Decline a customer order | `accounting.clients_orders.create` / `accounting.clients_orders.update` | `accounting.clients_orders.create` / `accounting.clients_orders.update` |
| `accounting.clients_orders.transition` | Client Orders · Change status, including reopening when allowed | `accounting.clients_orders.create` / `accounting.clients_orders.update` | `accounting.clients_orders.create` / `accounting.clients_orders.update` |
| `accounting.supplier_invoices.view` | Supplier Invoices · View supplier invoices | — | Same ID |
| `accounting.supplier_invoices.create` | Supplier Invoices · Add supplier invoices | — | Same ID |
| `accounting.supplier_invoices.update` | Supplier Invoices · Edit supplier invoices | — | Same ID |
| `accounting.supplier_invoices.delete` | Supplier Invoices · Remove supplier invoices | — | Same ID |
| `accounting.supplier_invoices.payment` | Supplier Invoices · Record payments | `accounting.supplier_invoices.create` / `accounting.supplier_invoices.update` | `accounting.supplier_invoices.create` / `accounting.supplier_invoices.update` |
| `accounting.supplier_invoices.transition` | Supplier Invoices · Change status, including reopening when allowed | `accounting.supplier_invoices.create` / `accounting.supplier_invoices.update` | `accounting.supplier_invoices.create` / `accounting.supplier_invoices.update` |
| `accounting.supplier_orders.view` | Supplier Orders · View purchase orders | — | Same ID |
| `accounting.supplier_orders.create` | Supplier Orders · Add purchase orders | — | Same ID |
| `accounting.supplier_orders.update` | Supplier Orders · Edit purchase orders | — | Same ID |
| `accounting.supplier_orders.delete` | Supplier Orders · Remove purchase orders | — | Same ID |
| `accounting.supplier_orders.history` | Supplier Orders · Read previous versions and revisions | `accounting.supplier_orders.view` | `accounting.supplier_orders.view` |
| `accounting.supplier_orders.restore` | Supplier Orders · Restore a previous version | `accounting.supplier_orders.update` | `accounting.supplier_orders.update` |
| `accounting.supplier_orders.transition` | Supplier Orders · Mark a purchase order as sent | `accounting.supplier_orders.create` / `accounting.supplier_orders.update` | `accounting.supplier_orders.create` / `accounting.supplier_orders.update` |
| `projects.manage.view` | Projects · Browse assigned projects | — | Same ID |
| `projects.details.view` | Advanced project data · Open project details | `projects.manage.view` | Same ID |
| `projects.economics.view` | Financial data · See project and task revenue, costs and margins | — | Financial reader |
| `projects.economics.edit` | Financial data · Set or clear revenue and amounts | `projects.economics.view` | Financial writer |
| `projects.manage.create` | Projects · Open a project for an assigned client | — | Same ID |
| `projects.manage.update` | Projects · Edit assigned jobs | — | Same ID |
| `projects.manage.delete` | Projects · Remove assigned jobs | — | Same ID |
| `projects.manage.transition` | Projects · Change project status | `projects.manage.update` | `projects.manage.update` |
| `projects.manage.link` | Projects · Link or unlink orders and offers | `projects.manage.create` / `projects.manage.update` | `projects.manage.create` / `projects.manage.update` |
| `projects.manage_all.view` | All projects · View any job | — | Same ID |
| `projects.manage_all.create` | All projects · Open jobs for unassigned customers as well | — | Same ID |
| `projects.manage_all.update` | All projects · Edit any job | — | Same ID |
| `projects.manage_all.delete` | All projects · Delete a job even without an assignment | — | Same ID |
| `projects.assignments.view` | Participants · Inspect assignments across projects and tasks | — | Same ID |
| `projects.assignments.update` | Participants · Edit assignments within scope | — | Same ID |
| `projects.assignments.tasks` | Participants · Assign people to tasks, including from employee profiles | `projects.assignments.update` / `hr.employee_assignments.update` | `projects.assignments.update` / `hr.employee_assignments.update` |
| `projects.assignments.projects` | Participants · Manage job participants, including from employee profiles | `projects.assignments.update` / `hr.employee_assignments.update` | `projects.assignments.update` / `hr.employee_assignments.update` |
| `projects.resales.view` | Resales · View resales and their line items | `projects.economics.view` | Same ID |
| `projects.resales.create` | Resales · Add resales and their line items | `projects.economics.view` + `projects.economics.edit` | Same ID |
| `projects.resales.update` | Resales · Edit resales and their line items | `projects.economics.view` + `projects.economics.edit` | Same ID |
| `projects.resales.delete` | Resales · Remove resales and their line items | `projects.economics.view` | Same ID |
| `projects.rules.view` | Project Rules · View job automation rules | — | Same ID |
| `projects.rules.create` | Project Rules · Define alert conditions and recipients | — | Same ID |
| `projects.rules.update` | Project Rules · Edit or pause rules | — | Same ID |
| `projects.rules.delete` | Project Rules · Remove automation rules from a job | — | Same ID |
| `projects.tasks.view` | Tasks · View assigned tasks | — | Same ID |
| `projects.tasks.create` | Tasks · Add tasks to assigned projects | — | Same ID |
| `projects.tasks.update` | Tasks · Edit assigned tasks | — | Same ID |
| `projects.tasks.delete` | Tasks · Remove assigned tasks | — | Same ID |
| `projects.tasks_all.view` | Tasks (All) · View tasks on any job | — | Same ID |
| `projects.tasks_all.create` | Tasks (All) · Add tasks to unassigned jobs as well | — | Same ID |
| `projects.tasks_all.update` | Tasks (All) · Edit tasks on any job | — | Same ID |
| `projects.tasks_all.delete` | Tasks (All) · Remove tasks on any job | — | Same ID |
| `hr.costs.view` | Personal Cost · Read own hourly cost | — | Same ID |
| `hr.costs.update` | Personal Cost · Set own hourly cost | — | Same ID |
| `hr.costs_all.view` | Other Users' Costs · View other employees’ hourly costs | — | Same ID |
| `hr.costs_all.update` | Other Users' Costs · Edit other employees’ hourly costs | — | Same ID |
| `hr.employee_assignments.update` | Employee Assignments · Assign customers and manage permitted memberships from HR | — | Same ID |
| `hr.external.view` | External · View contractor profiles | — | Same ID |
| `hr.external.create` | External · Add contractor profiles | — | Same ID |
| `hr.external.update` | External · Edit contractor profiles | — | Same ID |
| `hr.external.delete` | External · Remove contractor profiles | — | Same ID |
| `hr.internal.view` | Internal · View employee profiles | — | Same ID |
| `hr.internal.update` | Internal · Edit employee profiles | — | Same ID |
| `hr.work_units.view` | Competence Centers · View managed competence centers | — | Same ID |
| `hr.work_units.create` | Competence Centers · Add managed competence centers | — | Same ID |
| `hr.work_units.update` | Competence Centers · Edit managed competence centers | — | Same ID |
| `hr.work_units.delete` | Competence Centers · Remove managed competence centers | — | Same ID |
| `hr.work_units.assign` | Competence Centers · Assign competence center members | `hr.work_units.update` | `hr.work_units.update` |
| `hr.work_units_all.view` | Competence Centers (All) · View any competence center | — | Same ID |
| `hr.work_units_all.create` | Competence Centers (All) · Add any competence center | — | Same ID |
| `hr.work_units_all.update` | Competence Centers (All) · Edit any competence center | — | Same ID |
| `hr.work_units_all.delete` | Competence Centers (All) · Remove any competence center | — | Same ID |
| `reports.ai_reporting.view` | AI Reporting · View personal AI report conversations | — | Same ID |
| `reports.ai_reporting.create` | AI Reporting · Send AI requests and start conversations | — | Same ID |
| `reports.ai_reporting.rename` | AI Reporting · Rename own conversations | `reports.ai_reporting.view` | `reports.ai_reporting.view` |
| `reports.ai_reporting.archive` | AI Reporting · Archive own conversations | `reports.ai_reporting.view` | `reports.ai_reporting.view` |
| `reports.ai_reporting.edit` | AI Reporting · Edit and rerun a previous question | `reports.ai_reporting.create` | `reports.ai_reporting.create` |
| `reports.cost.view` | Cost reports · See hourly and aggregate costs in reports | `projects.economics.view` | Same ID |
| `reports.time_report.view` | Time reports · Generate own time reports | — | Same ID |
| `reports.time_report.export` | Time reports · Export the full report as CSV | `reports.time_report.view` | `reports.time_report.view` |
| `reports.time_report_all.view` | Time reports (All users) · Include other permitted users in reports | — | Same ID |
| `administration.authentication.view` | Authentication · View authentication providers | — | Same ID |
| `administration.authentication.update` | Authentication · Edit authentication providers | — | Same ID |
| `administration.email.view` | Email · View mail server settings | — | Same ID |
| `administration.email.update` | Email · Edit mail server settings | — | Same ID |
| `administration.email.test` | Email · Test SMTP and send test emails | `administration.email.update` | Admin or `administration.email.update` |
| `administration.general.view` | General · View organization settings | — | Same ID |
| `administration.general.update` | General · Edit organization settings | — | Same ID |
| `administration.general.brand` | General · Customize branding | `administration.general.update` | Admin or `administration.general.update` |
| `administration.general.codes` | General · Configure numbering and revisions | `administration.general.update` | Admin or `administration.general.update` |
| `administration.general.validate` | General · Validate AI models | `administration.general.update` | Admin or `administration.general.update` |
| `administration.logs.view` | Logs · View system logs | — | Same ID |
| `administration.logs.update` | Logs · Configure system logging | — | Same ID |
| `administration.logs.test` | Logs · Test SIEM forwarding | `administration.logs.update` | Admin or `administration.logs.update` |
| `administration.logs.forward` | Logs · Enable or disable SIEM forwarding | `administration.logs.update` | Admin or `administration.logs.update` |
| `administration.roles.view` | Roles · View roles | — | Same ID |
| `administration.roles.create` | Roles · Create a custom role | — | Same ID |
| `administration.roles.update` | Roles · Rename custom roles | — | Same ID |
| `administration.roles.delete` | Roles · Delete an unused custom role | — | Same ID |
| `administration.roles.grant` | Roles · Grant role permissions | `administration.roles.update` / `administration.roles.create` | Admin or `administration.roles.update` / `administration.roles.create` |
| `administration.user_management.view` | User Management · View managed accounts | — | Same ID |
| `administration.user_management.create` | User Management · Add managed accounts | — | Same ID |
| `administration.user_management.update` | User Management · Edit managed accounts | — | Same ID |
| `administration.user_management.delete` | User Management · Remove managed accounts | — | Same ID |
| `administration.user_management.sso` | User Management · Provision an SSO account in a browser session | `administration.user_management.create` + `administration.authentication.update` | `administration.user_management.create` + `administration.authentication.update` |
| `administration.user_management.assign` | User Management · Assign user roles | `administration.user_management.update` + browser session | Admin or `administration.user_management.update` |
| `administration.user_management_all.view` | User Management (All) · View any account | — | Same ID |
| `administration.webhooks.view` | Webhook · View webhook destinations | — | Same ID |
| `administration.webhooks.create` | Webhook · Add webhook destinations | — | Same ID |
| `administration.webhooks.update` | Webhook · Edit webhook destinations | — | Same ID |
| `administration.webhooks.delete` | Webhook · Remove webhook destinations | — | Same ID |
| `settings.view` | Settings · View personal preferences | — | Same ID |
| `settings.update` | Settings · Edit personal preferences | — | Same ID |
| `docs.api.view` | API Documentation · View API documentation | — | Same ID |
| `docs.frontend.view` | Frontend Documentation · View the user guide | — | Same ID |
| `notifications.view` | Notifications · View personal notifications | — | Same ID |
| `notifications.update` | Notifications · Mark notifications as read | — | Same ID |
| `notifications.delete` | Notifications · Remove personal notifications | — | Same ID |
| `access.mcp.view` | MCP · Read through MCP | — | Account |
| `access.mcp.write` | MCP · Write through MCP with a full token | `access.mcp.view` | Account |
| `access.mcp.issue` | MCP · Issue personal MCP tokens | `access.mcp.view` | Account |
| `access.mcp.bulk` | MCP · Submit batch MCP operations | `access.mcp.view` | Account |
| `access.personal.renew` | Personal token · Renew the personal API token | — | Account |
| `access.tables.export` | Tables · Export visible tables, weekly timesheets and RIL | — | Account |
| `access.views.create` | Saved views · Save a view | — | Account |
| `access.views.update` | Saved views · Edit own or writable shared views | — | Account |
| `access.views.delete` | Saved views · Delete own views | — | Account |
| `access.views.share` | Saved views · Share views and manage recipients | — | Account |
