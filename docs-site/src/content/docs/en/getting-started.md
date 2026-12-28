---
title: Get started
description: Sign-in, navigation, and initial settings for working in Praetor.
sidebar:
  order: 1
---

## Sign in

Sign in with the email and password issued by your administrator, or choose the identity provider shown on the sign-in page. If your provider requires an additional verification step, complete it on the provider’s sign-in page.

For first startup on an empty database, the operator sets `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. Both variables can be cleared after the administrator has been created. See **Administration → Authentication** for configured providers and the inactivity timeout.

In local development (`NODE_ENV=development`), Praetor can generate and persist the app's signing secret and encryption key. Keep the generated secrets with the development database to retain working sessions, API tokens, and encrypted settings across restarts.

The source Compose template comes with a sample administrator for local development on a fresh database. Use the email and password from `.env.example` to sign in on loopback. For other environments, set your own bootstrap credentials.

## Navigation

With an active session, opening the Praetor root URL (`/`) takes you to the first page available to your role.

The top bar shows the current section and page, for example **Timesheets › Time Tracker**. On pages with tabs, the last item shows the active tab. For example, selecting **Tasks** in **Projects › Jobs** changes the path from **Projects › Jobs › Jobs** to **Projects › Jobs › Tasks**. The top bar also shows notifications and the local date, which updates at midnight. Look for the main action at the right edge of the first row in the content area, alongside the tabs on pages with tabs.

After opening a job and selecting **Back to jobs**, use your browser’s **Back** button to reopen that job and **Forward** to return to the list. Jumping directly between jobs in your browser history reopens the selected job.

Open notifications with the bell. Press **Tab** to reach the actions, including **Delete**, or **Esc** to close the panel and return focus to the bell.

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

Most lists in Praetor (projects, tasks, customers, suppliers, accounting documents, users) use a shared table where you can show or hide columns, sort, and apply filters. You can save a combination as a **named view** to recall it later. A view name can contain up to 255 characters.

**Fit columns to content** (↔) next to **Decrease font size** is on by default each time you open a table. Visible columns fit their headers and widest values. Scroll horizontally within the table when needed. You can still change the font size while the button is active.

The calculation includes every row available to the table, even on other local pages or excluded by table filters. If the server sends only part of the results, Praetor uses the rows received and updates the widths when the data changes. Press the button to restore your manual widths and resume dragging column edges. **Reset columns** also turns off automatic sizing. This setting is temporary and leaves saved views unchanged.

In manual mode, you can narrow a column until just its title and header controls fit. Some editors need more space. If a value is cut off, turn **Fit columns to content** back on to read it in full.

In table rows, a border marks fields where you can enter text or numbers. Press **Tab** to move to the next control.

Editable dropdowns in table rows use the same border and arrow as form fields. Press **Tab** to move to a dropdown and see its focus outline. Press **Enter** to open the menu, use the arrow keys to move through options, and press **Enter** to confirm.

Active filters remain associated with each table in the browser: if you move to another section and come back, Praetor restores the selection automatically. When the table is opened normally, **Clear filters** removes both the visible filters and the values remembered for that table. Filters supplied by a direct link always take precedence but remain temporary: clearing them from the view does not replace the selection remembered by the browser.

In **Columns**, drag the handle beside a column name to move it. With the keyboard, focus the handle and use the left and right arrows or **Alt + ↑** and **Alt + ↓**. Select the name to show or hide the column where available. After a manual order or visibility change, the **Save the custom view?** suggestion to the left of **Export** opens the new custom-view dialog prefilled with the current layout. You can also change the order in the column list while adding or editing a view, either by dragging the handle or using the up and down arrow keys. **Reset columns** restores both the default visibility and order. Unsaved manual changes are temporary, while a named view preserves and shares column visibility and order together with data sorting and filters.

Additional form fields, such as document notes, start hidden. Available columns depend on your role’s permissions.

In **Columns → Custom views**, select the **Set as default** star next to a view, including a read-only shared view. The filled star marks your choice for that table. You can switch views or change filters, sorting and columns temporarily. Returning to the page or reloading restores your default. Direct link filters take priority. Select another star to switch defaults or the filled star to clear your choice. Server-backed defaults follow your account across devices. Local defaults stay in this browser.

Named views are stored on the server and owned by whoever creates them, so they stay available from any device and can be shared. The owner can **share** a view with specific users, granting each one **read** access (apply only) or **write** access (edit, rename, and re-save it — and the change then applies to everyone the view is shared with). Only the owner can **delete** a view or manage its sharing; read recipients can still **duplicate** it into their own editable copy. Views shared with you show a badge with the author and your access level, and edits made by write recipients propagate the next time you load or apply the view, not in real time. Changing only the name leaves any column changes saved by another editor while your dialog was open intact.

This browser remembers filters, column widths, local views, their order and the active view separately for each account and role. The text size applies to all common tables and status badges within the same account and role. Switching back restores those preferences. Page size stays with your account across roles.

After an upgrade, Praetor removes old filters without an owner when you open the table. It leaves unowned local views on the device without applying or uploading them. Recreate them under your own account if needed. Views already saved on the server remain available under their existing permissions.

Shared views are backed by the `GET/POST/PUT/DELETE /api/views/*` endpoints documented in the **API** section. On the development side, a table enables the server-backed, shareable mode only when it receives a stable `viewKey` (for example `projects.directory`): the key namespaces the view and prevents collisions between different tables; tables without a `viewKey` keep saving views in the browser only.

If the connection drops while saving a new view or favorite, retry the unchanged save in the same open form. Praetor can recover the saved item for up to 24 hours. After a reload, check the list before saving again. A successful save ends that attempt.

## Personal settings

Saving your profile updates only the fields you edited and trims spaces around your name. If another tab changed the same field, copy your edits and reload the page to review the latest value.

Open the menu with your name and role at the bottom of the sidebar to access settings, read the documentation, switch roles if you have multiple profiles, or sign out. On a small screen, open the sidebar with the button at the top left.

On desktop, use the button beside the breadcrumb, the right edge of the sidebar, or **Ctrl+B** (**⌘+B** on Mac) to collapse or expand it. Your browser remembers this choice for seven days. When the sidebar is collapsed, the icons identify sections. Expand it to access individual pages. You can still open the account menu from your avatar.

Choose **Settings** to open the dialog over your current page. Use **Search settings** above the section list to find a section or a preference such as theme, language, or table page size. Choose a result to open its section. Close the dialog with **Close settings** or **Escape** to return to the page.

If you close and reopen settings while a save is in progress, you still see your latest choices for language, density, rows per page and RIL. You can change them again. Praetor saves changes to each preference in the order you made them.

Changes in other tabs to different RIL weekdays are preserved. If the same day has changed, reload before trying again.

In **Settings → Preferences → Interface density**, **Auto** is the default. It uses **Standard** when the browser window is at least 1600 px wide and 1000 px tall. If either dimension is smaller, it uses **Compact** with smaller text and tighter spacing.

Auto uses the logical window size, including browser toolbars. When you resize the window or move it to another display, Praetor uses the dimensions reported by the browser. If the dimensions are unavailable, Praetor uses **Standard**. Your account saves **Auto**, so each window can adapt independently.

Choose **Standard** or **Compact** to keep density fixed. Praetor respects browser zoom. Some browsers may report a different window size when you change zoom.

In **Settings → Preferences**, choose **Default rows per page** to apply 5, 10, 20, or 50 rows to tables where you have not selected a page size. The choice is saved to your account. A page size you choose in a table’s footer takes precedence for that table in the current browser. Select **Use each table’s default** to restore the original defaults for tables without an individual choice.

On upgrade, Praetor resets old table page sizes stored in the browser without an account. Table choices already associated with your account are preserved.

For an inactivity warning, choose **Stay Logged In** to resume work. At the maximum session duration, activity cannot extend the deadline. Choose **Continue** to work until then, or sign out and sign in again.

If server logout cannot be confirmed, Praetor still clears the local session and displays a warning because other Praetor sessions and the identity-provider session, if used, may remain active. Before signing in again, close the browser or sign out directly from the provider, especially on a shared device.

The **Security** tab contains password changes and your personal access token for API use. Changing your password keeps your selected role in the current session, revokes every other session for your account, and invalidates your previously issued personal access and MCP tokens. Other open sessions return to sign-in on their next authenticated request. Reconfigure each API integration with a fresh token. Praetor records the password change in its audit log. The personal access token inherits your permissions and appears masked after creation or renewal. Praetor rejects it after 30 days of inactivity unless an administrator changes `PAT_IDLE_TIMEOUT_MS` on the server.

Always check that you are using the right role before changing administrative or accounting data.
