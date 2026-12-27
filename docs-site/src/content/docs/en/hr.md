---
title: HR and employees
description: Managing HR profiles for internal employees, external employees, and application users.
sidebar:
  order: 4
---

## Employee records

The **HR** module manages operational employee data separately from access controls. The **Internal Employees** and **External Employees** screens show the details HR needs for daily work: employee code, company phone, email, role, department derived from competence centers, responsible user, contract type, HR status, work location, hire or termination dates, and personal profile data with full name, personal phone, full address, and notes.

Application users with Praetor access appear among internal employees when you have the right HR permissions. This lets HR maintain the operational profile for people who also use the application, while **Administration > Users** stays focused on roles, permissions, authentication method, account status, and other security controls.

## Internal and external profiles

The editor sends only changed fields. Saving notes leaves phone numbers and hourly rates untouched. If someone else has already changed a field you edited or the same rate calendar, the form keeps your draft. Copy your edits and reopen the record to compare before saving again.

While Praetor saves the employee profile, you cannot edit or close the form. If the save fails, the form stays open with your draft.

Use **Internal Employees** for company personnel and application users. Use **External Employees** for contractors, consultants, suppliers, or other outside resources that need to be tracked in HR and project workflows but do not have an application account.

The HR tables expose the fields needed for quick review: employee code, email and company phone in separate columns, role, department, responsible user, and HR status. Open a row to update the profile when you have the matching update permission.

In **HR → External Employees**, choose **Manage Assignments** from the row actions. Removing a task keeps previously assigned projects and clients. If you remove the last project for a client, only direct client access remains. To assign that client directly after removal, save and reopen the dialog. If someone else has saved changes in the meantime, select **Reload assignments**. Reloading discards your unsaved changes. Review the latest assignments and reapply any changes you still need.

In **HR → Internal Employees**, open the user’s row actions and choose **Manage Assignments**. The **Assigned Tasks** dialog shows one task per row. Use the table filters to search by task, project, or client. If you have edit access, select **Associate task**, search for the task, and confirm. To remove an eligible assignment, open the three-dot menu in the row’s **Actions** column and choose **Remove assignment**. Project and client access remain available. The column appears when you can remove at least one assignment. Select **Save Assignments** to apply your changes or **Cancel** to discard them. Closing the dialog also discards unsaved changes and returns you to the user row. A new assignment includes the project and client access needed to use the task.

**Logged hours** shows the selected user’s saved hours for each task across the available history. The summary uses actual entries linked by task ID and excludes placeholders. Open **Columns** to add **Last work date** (the latest date worked), **Time entries** (the number of included entries), **Assignment source** (the current association’s source), and **Task status** (enabled or disabled for everyone). Viewing time data requires Tracker read access for that user. A dash indicates missing or unavailable data. An actual zero-hour entry displays **0**. The CSV includes visible columns and follows the table’s filters and sort order. On narrow screens, scroll horizontally to see more columns.

Editing requires `hr.employee_assignments.update` and `projects.assignments.tasks`. Adding a missing project also requires `projects.assignments.projects`. User management alone grants no assignment access.

The **Department** field is read-only in the HR profile: Praetor derives it from the active competence centers the person belongs to, sorted alphabetically and separated by commas. Change memberships from **Competence Centers**, not from the HR form. **Responsible** is optional and can only point to an active application user other than the employee themselves.

HR status describes the employee lifecycle (**Active**, **Onboarding**, **On leave**, **Terminated**) and does not disable application access. To block an application account, keep using the account status in **Administration > Users**.

In demo environments, the data seed includes realistic HR profiles for application users, non-login internal employees, and external collaborators, so the HR screens immediately show complete examples of contract, location, status, and contact data.

## Name, email, and company providers

For local users, HR can update name and email directly from the employee profile's **Company Profile** section. Email is saved through the same settings-backed path used by personal settings, so it stays consistent with the rest of the application.

## Hourly costs by period

With cost visibility permission, the employee record shows a table with **From**, **To**, and **Hourly cost**. The first period always starts **From the beginning** and the last ends at **Present**. Adding an effective date closes the preceding period on the day before it. You can edit a date or rate, or delete any period after the first; deleting one automatically extends the preceding period.

The employee profile and cost calendar are saved atomically. When the calendar changes, Praetor recalculates that person's timesheet entries using the rate effective on each entry date, including historical entries. New entries, date changes, and recurring generation also resolve cost from the entry date.

HR tables continue to summarize the rate effective today. **Administration > Users** does not display or edit costs: rates are managed only in the HR employee record. `hr.costs.view` and `hr.costs_all.view` control reading, while their matching `update` permissions control editing.

SSO profiles show identity fields as read-only. Sign-in uses the stable provider subject the administrator assigned when creating the Praetor account.

## Permissions

HR detail visibility follows the employee type:

- **Internal HR - View/Update** allows reading or changing HR details for internal employees and application users treated as internal employees. Creating and deleting internal profiles instead uses **User Management - Create/Delete** permissions, even when the action starts from the HR screen.
- **External HR - View/Update** allows reading or changing HR details for external employees.

The **Admin** role no longer includes HR access by default: account creation, account status changes, and role management remain in **Administration > Users**, while HR employee records require the matching HR permissions.

Without the matching HR permissions, HR fields are omitted from user API responses and are unavailable in the screens. Account administration controls remain governed by user administration permissions.

## Competence centers

If you lose the response, retry in the same dialog without changing the draft. Praetor recognizes the retry for 24 hours. If someone else changed the name, description or status, the save stops. Copy any edits you want to keep, close the dialog and reopen it to review the latest details. Changes to managers or members also stop a pending deletion.

If someone else changes assignments while you edit, the dialog reloads the list and reapplies your additions and removals. Review the draft and save again to confirm.

Competence centers connect people, costs, and assignments. Keep competence-center memberships current because they feed the **Department** field shown in HR profiles, as well as cost, availability, and project team composition analysis.

Competence-center permissions without the **All** scope remain limited to centers the user manages: updating, deleting, and managing members require the user to be a center manager. When creating a center or changing its managers, the user must keep themselves as a manager and may add only people already in their managed HR scope as additional managers. The matching **All** action permission enables the operation across scopes.

Choose a competence center from the selector at the top left. The actions available to your role appear on the right. **New Competence Center** selects the newly created center automatically. The center name can contain up to 255 characters and stays visible in the selector. If you have permission to edit the center, open **Edit** to view or change its name and description. Check the center name before confirming **Delete**.

The **Managers** column is on the left and **Members** is on the right. Each column shows one person per row and the total beside its heading. Type a name to search all pages in that column. The counter shows the number of matches alongside the total. If more than seven people match, use the arrows at the bottom to change pages. Searching or changing pages in one column leaves the other unchanged. Switching centers clears both searches and returns both lists to the first page.

In **Manage Managers**, search for users and move them between columns by double-clicking or using the selection buttons. Confirm with **Save Managers**. They appear in the same order on the page and in the dialog. To add or remove members, choose **Manage Members** and confirm with **Save Assignments**. This action also requires permission to assign members. If the user directory fails to load, you can still see and remove existing members of the center.

If **Save Assignments** fails, the dialog stays open. If a warning confirms that assignments were saved but HR data could not be refreshed, the dialog closes and you may still see the previous data. Reload the page to verify your changes without submitting them again.

New managers are also added as members. If you remove a manager from the members list, they remain a manager and saving the manager list again leaves them off the members list. Removing the manager role leaves membership unchanged.
