---
title: Get started
description: Sign-in, navigation, and initial settings for working in Praetor.
sidebar:
  order: 1
---

## Sign in

Sign in with the credentials provided by your administrator. If your company uses LDAP or single sign-on, you may be redirected to the company identity provider before entering the platform.

Before starting an installation, the operator must generate a unique database password and set it as `POSTGRES_PASSWORD` (or `DB_PASSWORD` when starting the backend directly). Praetor always requires an explicit database password; outside local runtimes configured for development or testing, it also rejects default and published placeholder values.

For a new installation, the operator must generate a unique password and set it as `ADMIN_DEFAULT_PASSWORD` before first startup. Praetor does not create the `admin` account when the value is blank or matches a previously published default credential. Upgrades do not need the variable when the `admin` account already exists.

When enabling the demo dataset with `DEMO_SEEDING=true`, also set a unique `DEMO_USER_PASSWORD`. In Docker stacks the backend refuses demo seeding when `NODE_ENV=production` (the image default): set a non-production value (for example `development`) together with the other variables. The refresh stops before cleaning or reseeding demo data if the value is blank or matches the former public password. Every refresh resets demo accounts to this password without changing the dataset's deterministic identities and relationships.

If the session stays idle for too long, Praetor asks you to sign in again. This protects open sessions from unauthorized use.

## Navigation

The page title sits above the scrollable content area. The date and notifications sit at the top right. Look for the main action at the right edge of the first row in the content area, alongside the tabs on pages with tabs.

The sidebar groups the main modules. Available items depend on your role:

- **Timesheets** for time entries and recurring tasks.
- **CRM** for customers and suppliers.
- **Catalog** for the internal listing.
- **Sales** for quotes and offers.
- **Accounting** for orders and invoices.
- **Projects** for tasks, customers, and progress.
- **HR** for employee profiles, operational details, and competence centers.
- **Reports** for analysis and AI reporting.
- **Administration** for configuration and audit.

## Table views and sharing

Most lists in Praetor (projects, tasks, customers, suppliers, accounting documents, users) use a shared table where you can show or hide columns, sort, and apply filters. You can save a combination as a **named view** to recall it later.

Active filters remain associated with each table in the browser: if you move to another section and come back, Praetor restores the selection automatically. When the table is opened normally, **Clear filters** removes both the visible filters and the values remembered for that table. Filters supplied by a direct link always take precedence but remain temporary: clearing them from the view does not replace the selection remembered by the browser.

Use the handle in a column header to drag that column into position; with the keyboard, use the left and right arrow keys on the same handle. The **Columns** menu also lets you show or hide available columns. After a manual order or visibility change, the **Save the custom view?** suggestion to the left of **Export** opens the new custom-view dialog prefilled with the current layout. You can also change the order in the column list while adding or editing a view, either by dragging the handle or using the up and down arrow keys. **Reset columns** restores both the default visibility and order. Unsaved manual changes are temporary, while a named view preserves and shares column visibility and order together with data sorting and filters.

Named views are stored on the server and owned by whoever creates them, so they stay available from any device and can be shared. The owner can **share** a view with specific users, granting each one **read** access (apply only) or **write** access (edit, rename, and re-save it — and the change then applies to everyone the view is shared with). Only the owner can **delete** a view or manage its sharing; read recipients can still **duplicate** it into their own editable copy. Views shared with you show a badge with the author and your access level, and edits made by write recipients propagate the next time you load or apply the view, not in real time.

View-only preferences such as row density, text size, column widths, and which view is active stay local to the browser, and are therefore private to each device. Text size is a single preference shared by all common tables: changing it in one view also applies it to the others and scales status badges consistently.

Shared views are backed by the `GET/POST/PUT/DELETE /api/views/*` endpoints documented in the **API** section. On the development side, a table enables the server-backed, shareable mode only when it receives a stable `viewKey` (for example `projects.directory`): the key namespaces the view and prevents collisions between different tables; tables without a `viewKey` keep saving views in the browser only.

## Personal settings

Open the menu with your name and role at the bottom of the sidebar to access settings, read the documentation, switch roles if you have multiple profiles, or sign out. In the collapsed sidebar, use the avatar to open the same menu. Use the button at the top of the sidebar to collapse or expand it. On a small screen, open the sidebar with the button at the top left. Language and appearance preferences are in settings.

If server logout cannot be confirmed, Praetor still clears the local session and displays a warning because other Praetor sessions and the identity-provider session, if used, may remain active. Before signing in again, close the browser or sign out directly from the provider, especially on a shared device.

The **Security** tab contains password changes and your personal access token for API use. Changing your password immediately revokes every other active session for your account *and* invalidates every personal access token and MCP token you previously issued: only the device you used to make the change stays signed in, every API integration must be re-keyed with a fresh token, and the operation is recorded in the audit logs. The token inherits your user permissions; copy it when it is created or renewed, because it is shown only in masked form afterward. The token is also rejected after 30 days without use — renew it before it goes idle, or have an administrator adjust the idle window via the `PAT_IDLE_TIMEOUT_MS` server environment variable.

Always check that you are using the right role before changing administrative or accounting data.
