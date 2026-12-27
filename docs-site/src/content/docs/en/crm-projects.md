---
title: CRM, catalog, and projects
description: Managing customers, suppliers, products, jobs, tasks, and competence centers.
sidebar:
  order: 3
---

## Customers and suppliers

When you edit a customer or supplier, Praetor saves only the fields you change. If someone else has changed the same fields, the form stays open and none of your edits are saved. Copy your edits, reload the page and compare them with the updated record. Contacts count as a single list. To remove a customer’s description, website, ATECO code or street number, clear the field and save. The full address updates automatically.

When saving a customer or a company profile option, wait for the response before editing or closing the form. Save or cancel the current contact draft before starting another contact. You can edit other details while keeping a legacy customer code such as `OLD/04` unchanged.

CRM records store the data used in commercial and accounting workflows. Keep names, contacts, addresses, and tax details updated before creating offers, orders, or invoices.

Avoid duplicates: before creating a new record, search for the customer or supplier first.

In master-data tables, contact references are available in dedicated columns. Supplier rows show contact person, email, and phone separately, like the customer list, so each value can be sorted, filtered, and read without opening the record.

Each supplier’s order total includes only sent orders, after discounts. Viewing the total requires permission to view supplier orders. A dash indicates an unavailable amount.

Customer and supplier records can contain multiple contacts, each with a required name and optional role, email, and phone. The first contact is the primary contact and supplies the contact-person, email, and phone columns in the directory; when it is removed, the next contact becomes primary. The contact list may also be left empty.

If a customer has an email address or phone number without a named contact, editing other fields preserves those details.

Certified email (PEC), IBAN and website are optional and independent of contacts. Enter an email address for PEC, an IBAN with or without spaces and a full HTTP or HTTPS URL without credentials. Users with access to supplier details can select these columns for display and export.

Client names can contain up to 255 characters. When creating or editing a client, enter up to 20 characters for the postal code, 100 for the city and province, and 30 for the street number. New clients, imports and code changes require a unique client code, ignoring case. If codes such as X1 and x1 already exist, you can still edit other details without changing the code. Linked sales or accounting documents prevent client deletion.

### Customer classification

Each customer has one **Classification**. Existing customers, new records and Excel imports start with **Lead**. Choose a different value on the customer form or per row when adding multiple customers. Filter the **Classification** column to see a group of customers. The CSV contains classification names and follows the current filters and visible columns.

Assigning a classification on creation, import or update requires `crm.clients.classify`. Otherwise the default applies to new customers and existing assignments stay unchanged. With permission to view and update customers and at least one of the actions to add, rename or remove classifications, open **Configuration → Classification** next to the add button. Search for a value or click **Add**, enter the name in the new row and click **Save**. Renaming a value updates its label for every linked customer. The default stays protected after a rename. Before confirming deletion of another value, reassign all customers using it, including disabled customers.

### Creating multiple clients and suppliers

The arrow beside **Add New Client** opens two actions for users who can create clients:

- **Add Multiple Clients** opens a horizontal table. Enter one client per row, add or remove rows, and submit the batch. Valid rows are created immediately; invalid rows stay in the dialog with errors shown in the relevant cells.
- **Import from Excel** downloads `praetor-clients-import.xlsx`, where you fill the highlighted cells and import up to 500 clients. The template includes instructions and dropdowns for typed fields. Sector, employee count, revenue, and office-count options are read from the CRM every time you download, so recent changes are included immediately.

The client template requires `clientCode`, `name`, and `fiscalCode`; it also provides `type`, `contactName`, `contactRole`, `email`, `phone`, `website`, `addressCountry`, `addressState`, `addressCap`, `addressProvince`, `addressCivicNumber`, `addressLine`, `atecoCode`, `sector`, `numberOfEmployees`, `revenue`, `officeCountRange`, and `description`. Do not change column names or order, sheets, or the protected structure. Only Praetor-generated XLSX templates up to 5 MiB are accepted. Valid rows are created even when other rows fail; after a partial result, **Import clients** retries only failed records. A typed value removed from the CRM after the template was downloaded is reported as invalid during import.

The arrow beside **Add New Supplier** offers the same workflows:

- **Add Multiple Suppliers** opens the table for entering and correcting a batch.
- **Import from Excel** downloads `praetor-suppliers-import.xlsx` and applies the same limits and structural checks as the client template.

Each supplier requires `supplierCode`, `name`, and `vatNumber`. The template identifies the primary-contact group with **Contact Name**, **Contact Role**, **Contact Email**, and **Contact Phone**, corresponding to `contactName`, `contactRole`, `email`, and `phone`; `pec`, `iban`, `website`, `address`, `taxCode`, `paymentTerms`, and `notes` are also optional. If role, email, or phone is entered, the contact name is also required; the import creates one primary contact per row. Additional contacts can be added later from the supplier record. Supplier codes must be unique case-insensitively on create, import, and update.

You can edit notes or other fields on a supplier record while keeping a legacy code such as `OLD/04`. If you change the code, the new value must follow the current format.

You can keep typing while a supplier record is saving. The save button becomes available again when the request finishes. If you made further changes, the form stays open. Save again to confirm them.

API and MCP creation require the same codes as the form. Client and supplier codes accept 1 to 50 ASCII letters, digits, hyphens and underscores. Omit the code on update to preserve the stored value. A blank or invalid code rejects the entire edit. Send text fields as JSON strings, even for all-digit codes.

Client and supplier quotes require the **Channel** field to record how the quote was communicated or negotiated. The same channel is visible in the quote tables. The options are shared by both quote modules: users with quote-management permissions can use the gear **Manage** button above the field to add, rename, or remove available channels and choose an icon from the provided set. Email, Phone, and WhatsApp are default values with their own icons and cannot be modified or deleted. Custom channels already used by existing quotes cannot be deleted.

### Protected deletion

A customer or supplier cannot be deleted while any related financial document (quote, offer, order, invoice) still references it. The delete request is rejected and the document is not lost: remove or cancel the linked documents first, then delete the record. This guardrail exists because an issued accounting document must remain traceable even if the counterparty record is no longer needed.

## Internal catalog

The catalog contains products, categories, units, and pricing logic. Catalog data feeds quotes, offers, and accounting documents. The catalog table narrows categories and subcategories after you filter by type. In the job and task archives, selecting a customer narrows the job options.

The catalog rounds cost and MOL to two decimals before calculating the sale price and margin. The displayed margin is the difference between the sale price and cost shown to the cent. Product names can contain up to 255 characters and codes up to 50. The maximum cost is 9,999,999,999,999.99. The rounded MOL must be between 0.01% and 99.99%. If someone renames the category while you edit only the description, the product keeps the renamed category.

In the create or edit product form, the **Manage** button above the **Type**, **Category**, and **Subcategory** fields opens the corresponding list of values. From there you can add or rename a value and delete it when existing links do not protect it. Type and category names must be unique case-insensitively.

Update the listing when costs, margins, or sales conditions change so new documents start from reliable data.

## Jobs and tasks

If a task has changed since you opened it, reload and review the latest values before saving again. New assignments or linked time entries also require a fresh review before deletion.

The detail page saves only the fields you edit. If someone else has updated the job, the save is rejected and your edits remain in the form. Copy your edits before reopening the job, then compare them with the current values. Enabling or disabling a job also requires a current version.

**Financial data** shows revenue and margins on accessible jobs and tasks. It is off for User. Changing amounts additionally requires financial editing and write permission on the record. Costs and budget indicators also require cost reporting access.

Jobs connect customers, tasks, and time entries. The module remains named **Projects**, but its operational pages are **Jobs** and **Resales**. Inside **Jobs**, use the **Jobs** and **Tasks** tabs to switch between the jobs archive and task management; the archive also shows each job's start and end dates. When your role allows creation, **Add Job** or **Add Task** appears to the right of the tabs.

For each job and task, you can set the billing type (retainer or time and materials) and the billing frequency (monthly or one-time) independently — both billing types support either frequency. If tasks use a billing type that differs from the job, the job is shown as mixed.

Use estimated monthly effort to plan recurring load and task duration as a generic multiplier. Total effort is calculated automatically as monthly effort × duration and is used to track progress against the overall expected hours. Task total revenue is calculated the same way: revenue × duration. Each task’s revenue is rounded to the nearest cent before adding it to the job total. Monthly effort and revenue are optional for initial tasks on **Internal** jobs and remain required for commercial jobs. Logged-hour totals apply task visibility and timesheet visibility independently: they show your own hours, include managed users for holders of the Timesheets permission, and include every user only with **All timesheets - View** (`timesheets.tracker_all.view`).

Creating a task in an assigned job requires both **Tasks - Create** (`projects.tasks.create`) and assignment to that job. The global **All tasks - Create** permission (`projects.tasks_all.create`) allows task creation in any job. Global job-view permissions alone do not authorize task creation and do not extend the user's assignments. From the task archive, choose a customer to narrow the jobs available. Starting from a job detail page keeps that job and its customer selected.

When someone changes job or task membership while your dialog is open, Praetor refreshes the list and reapplies your additions and removals. Review the result and save again.

The **Add Job** action opens a focused creation dialog. **Type** appears first: Active and Passive jobs include the client, client order, name, dates, optional offer, status, billing, optional revenue, and draft tasks; Internal jobs hide order and offer, automatically use the company name configured in Praetor as their client, and make both dates optional. After submission, users with advanced-data access are taken to the job detail page; other roles remain in the archive.

The new job form and the task form temporarily lock their fields while saving. In the task editor, clearing monthly effort or revenue resets it to zero. Clearing the duration restores the default of 1. Total effort uses the duration rounded to two decimal places.

The job and its draft tasks are saved together. Each task needs a name. If a task cannot be created, the dialog stays open and no job is saved. If the response is lost, retry from the same dialog with unchanged values within 24 hours. Closing and reopening the dialog starts a new creation.

The jobs archive remains available through the **Projects** permission (`projects.manage.view`). Opening the **job detail page** by clicking a row or using **Row actions → Job Details** on the keyboard additionally requires **Advanced project data** (`projects.details.view`), granted to Managers and Top Managers by default. Without it, the table keeps all operational columns but rows are not interactive, and the linked order, offer, revenue, and internal detail fields are withheld from API responses. The detail page replaces the legacy edit dialog and is laid out in two areas:

- The top section lays out the job fields horizontally (type, client, name, description, dates, status, billing, revenue, disabled toggle, plus order and offer for commercial jobs) next to the inline-editable job tasks table.
- Below, the **job dashboard** shows KPIs (total hours, total cost, team size, budget used %) and four charts: hours by user (broken down by task), hours by task (logged hours against the available effort), cost vs revenue, and monthly activity. Charts populate as time is logged against the job; before any entries exist, each chart shows an empty state. The page also surfaces a notice when (a) the job has more than 5,000 entries (only the most recent are loaded), (b) your role limits which users' entries you can see (totals reflect just your scope), or (c) you don't have permission to view time entries at all.
Deleting a job also deletes its tasks, time entries, rules and assignments. If those records change after you open the page, reload and review the job before confirming again.


Next to the job dashboard heading are two buttons, **Edit** and **Views**. **Edit** turns the whole dashboard — every KPI stat card, the job timeline, and all four charts — into a free-form layout you can rearrange. Drag a card by its header to move it anywhere on the 12-column grid, drag its right edge, bottom edge, or corner to resize it, and use the eye button on a card to hide it (or restore a hidden one). You can also move the focused card with the arrow keys, and resize it by holding **Shift** with the arrow keys. Cards float up to fill the gaps left behind. When you're done, keep the arrangement for this job or save it as a reusable view. Editing a job's dashboard creates a **per-job layout** that affects only that job. The **Views** menu lets you apply one of your saved views, choose **Use global default** (drop this job's custom layout so it follows the shared default again), or choose **Set as global default** (make the current arrangement the baseline for every job that doesn't have its own layout).

This browser keeps your global default, per-job layouts and active view separate for each account and role. Switching roles can change which cards you see. Switch back to recover your previous layout. After an upgrade, old layouts and presets without an owner stay on the device. Praetor skips them and never uploads them automatically. Recreate your preferred layout if needed.

**Named saved views** are stored on the server and owned by whoever creates them: they stay available from any device and can be shared. From the **Views** menu the owner can **share** a view with specific users, granting each one **read** access (apply only) or **write** access (edit, rename, and re-save it — and the change then applies to everyone the view is shared with). Only the owner can **delete** a view or manage its sharing; shared views show the author's initials in a small avatar (hover to see their full name) alongside your access level. Read recipients can still **duplicate** the view into their own editable copy. Edits made by write recipients propagate to others the next time they load or apply the view, not in real time. The **per-job layout** and your **personal global default**, by contrast, stay stored locally in your browser and private to each user. On narrow screens the cards stack in a single column and drag-and-drop editing is unavailable.

If the connection drops while saving a new view or favorite, retry the unchanged save in the same open form. Praetor can recover the saved item for up to 24 hours. After a reload, check the list before saving again. A successful save ends that attempt.

When creating or editing a job you can fill in:

- **Job start date** and **Job end date** — define the planned window. For **Active** and **Passive** jobs the start date is required; the end date is required unless status is **Perpetuo**, in which case it stays optional. **Internal** jobs may omit either or both so company activity can remain open-ended. When both are set, the end date must not precede the start date. Switching from Internal to a commercial type, or leaving **Perpetuo** on a commercial job, requires both dates in the same save when they are missing.
- **Client order** — links an **Active** or **Passive** job to a confirmed client order. Choose the customer first to see their confirmed orders. Changing or clearing the customer clears the order and offer. On a confirmed order, **Create job from order** opens the form with both fields filled in. Internal jobs cannot have an order.
- **Offer reference** — optionally links an Active or Passive job to a sent or accepted offer belonging to the selected customer. Internal jobs cannot have an offer.
- **Type** — classifies the job as **Active**, **Passive**, or **Internal**. It is required and shown in the archive and detail page. Internal jobs track company activity without an order, offer, or mandatory planning window; Praetor manages their client using the company name from Branding, while status, billing, revenue, tasks, timesheets, and normal permissions remain unchanged. Converting a linked job to Internal opens a confirmation that clears the local order and offer so all three changes are saved together; cancelling changes nothing. Switching back to Active or Passive restores the commercial fields and blocks saving until a confirmed order matching the client and both required dates are provided. Jobs that predate the type field remain Active and require explicit confirmation on their first edit.
- **Status** — tracks the job lifecycle and is visible as a column in the jobs archive. The values are **Da fare** (planned job, time entries allowed), **In corso** (active job, time entries allowed), **In pausa** (paused job, time entries blocked), **Terminato** (closed job, time entries blocked), and **Perpetuo** (permanent job, time entries allowed; end date optional and never treated as expired for timesheets even when in the past). The selector, information summary, and badges use consistent icons: a Stop square for **Da fare**, Play for **In corso**, Pause for **In pausa**, a checkmark for **Terminato**, and an infinity symbol for **Perpetuo**. The form shows an information icon next to the **Status** label with a short hover/focus summary. New jobs start as **Da fare**; existing jobs are initialized as **In corso**. **In pausa** and **Terminato** do not disable the job record: it remains visible in management for history and reopening by changing status.
- **Job revenue** — resolved with this precedence: (1) if the activities have a per-row revenue, the job revenue is the read-only sum of activity total revenues (`revenue × duration`); (2) otherwise you can enter it manually. The linked order total is not imported automatically as job revenue. If some tasks are hidden, the detail page hides job revenue, budget usage and the revenue line. If your access is limited to assigned tasks, the dashboard includes only entries linked to those tasks by ID. Historical entries without a verifiable task ID remain in the time tracker and are excluded from this calculation.

When a job ends, move its status to **Terminato** to block new time entries, then check that tasks are consistent and that no pending entries remain.

### Resales

The **Resales** entry in the Projects module manages economic resale operations separately from operational tasks, timesheets, and user assignments. The page is split into **Resales** and **Activities** tabs: the first tab shows the resales list with start and end dates, while Activities becomes available after selecting a resale and contains the economic summary plus resale activities. With create permission, the active tab’s add button appears to the right of the tabs. When creating a resale, choose the customer first to see their eligible **client orders**. Select a client order, exactly one **supplier order** linked to that client order, set the required **start date** and **resale due date**, and add at least one **resale activity** in the initial activities table: the system accepts the supplier order only when at least one client-order line references it. The resale due date must be on or after the start date.

If you lose the response, retry in the same form with unchanged values. If someone edited the same activity or deleted the category, refresh the page and review the current values before saving. Each client and supplier order pair can have only one resale.

Each resale shows **Resale revenue** as the sum of the revenues entered on its activities. The official **Resale cost** is imported from the supplier order total and is not edited manually. The create form shows both values as read-only fields while you fill in the activities. Resale activities are entered manually and include activity name, billing frequency (monthly, quarterly, annual, or one-time), category, cost, revenue, released status, independent due date, and notes.

The revenue preview adds up the revenues rounded to cents for each activity. While you create a resale or save a category, the form fields are locked until the response arrives. If saving fails, you can edit the draft and try again.

If you edit an activity while saving, the dialog keeps your later changes. Save again to apply them. Cost and revenue are rounded to cents when saved. For example, if you save 1.235 and type 2.25 while waiting, the first save records 1.24 and the draft keeps 2.25. If another edit conflicts, copy your draft and reopen the activity to review the saved values. If you retry creation after losing the response, copy any later edits and reopen the saved activity to apply them.

**Cost** and **Revenue** are required for every activity. Enter **0** for a zero amount. If you leave either field blank, you can correct it without losing your other edits in the dialog.

Activity costs remain editable: when the sum of activity costs does not match the supplier order total, the view shows a **variance**. The variance is an operational warning and does not block saving, so you can reconcile the activity costs progressively.

Category names can contain up to 100 characters, excluding leading and trailing spaces. Cost and revenue for each activity must each be between 0 and 9,999,999,999,999.99.

Activity names can contain up to 255 characters after trimming leading and trailing spaces. Category counts update on save without reloading the page.

Resale categories are a dedicated catalog seeded with **Hardware**, **Sottoscrizione**, and **Licenza**. You manage them from the **Resale Categories** button in the Resales view or from the **Category** control inside the create-resale form, matching the internal-listing product category flow; a category used by activities cannot be deleted.

Access is controlled by separate **Resales** permissions (`projects.resales.view/create/update/delete`), granted to the Manager and Top Manager profiles by default.

### Job rules

If someone changes a rule while you are editing it, refresh the rules before saving, toggling or deleting it. Automatic evaluations leave the configuration version unchanged. If the response is lost, retry in the same dialog with unchanged values within 24 hours.

The **Job rules** section on the detail page lets you create automatic controls from operational data that can evolve: name and description, enabled state, dates, revenue, billing type and frequency, lifecycle status, active/passive/internal classification, and type confirmation. Technical IDs and client, order, or offer links are not offered as conditions. Calculated metrics include logged cost and hours, budget percentage, days since start or until deadline, task counts, and planned effort. Hovering over a field in the selector shows a description of the value and how it is calculated. Text fields support equality, containment, prefix, and suffix; nullable text, date, and number fields also support **empty/not-empty** checks, while enums and booleans expose operators appropriate to their type. A condition can compare a field with a value or another compatible field, and multiple conditions can be combined with **AND** or **OR**.

Each rule can use **Continuous monitoring** or a **Periodic check**. Continuous monitoring evaluates current values and runs only when the condition changes from false to true. A periodic rule evaluates the latest completed day, week, month, quarter, or year once using the application time zone automatically, so it can run again on every cycle without duplicating a period. **Every month** runs on the first day; choosing **Custom** opens the same dialog used by recurring tasks, where you can select the first, second, third, fourth, or last weekday of the month, such as the first Monday or last Friday. The check always analyzes the previous calendar month. A new rule starts from the latest period already due; after service downtime, due but unevaluated periods are caught up in order instead of being skipped. Period metrics include hours, cost, entry count, active users, and used tasks. They can be filtered by one or more users and tasks. For example, to check every month whether user X logged time on task Y, choose **Every month** or a **Custom** pattern, select X and Y in the filters, and set **Hours in period = 0**. An empty filter includes every job user or task. Historical entries whose task has been deleted remain included in unfiltered checks, but they are not reassigned to a current task with the same name and are therefore excluded from task-filtered checks. If a user is removed from the job without historical time entries, or a selected user or task is deleted, the check is suspended to prevent false alerts: the filter is shown as **no longer available** and can be removed to resume checks.

When a rule is met, it can run one or more actions: notify selected assigned users or assigned users holding selected roles, and send a JSON event to an administrator-enabled webhook. Available roles must be held by at least one enabled assigned user, and role notifications never expand beyond job assignments. Webhook targets require **View webhooks** (`administration.webhooks.view`); existing hidden webhook actions are preserved when other details change. The payload includes the configuration, completed period, and available metrics. Cost conditions and their webhook values require **Cost reports**; without that permission, the rule is not exposed. The section uses **Project Rules** (`projects.rules`), granted to Managers and Top Managers by default. Re-enabling a rule or changing its conditions, mode, or schedule resets evaluation state for the next check.

### Assigning users

The **Assign Users** / **Manage Members** command in the job detail header manages who is assigned to the **job**. To assign members to an **activity**, use the action in the **Actions** column of the **Job activities** table (the same action is also available from the Activities view). Access to these dialogs is governed by the **Project Assignments** permission: the **View** action lets a role open the assignments of any job or activity regardless of its own membership, while **Update** lets it edit them. Task-edit permissions do not grant assignment-management access. Managers and Top Managers hold both assignment permissions by default, so they can manage assignments even when they are not members of the job or activity. For tasks, the server accepts only enabled users who are visible to the editor and eligible for assignment; disabled users, Top Managers, and admin-only users are rejected even in direct API requests.

From **Jobs → Activities**, open an activity and select **Users** to see its associated users you have permission to view. If you can edit assignments, choose **Add**, select a user and confirm. The association is also visible from **Users → Tasks**.

## Competence centers

Competence centers connect people, costs, and assignments. They support HR analysis and economic job control.

Only users with the right permissions should change costs, assignments, or historical data.
