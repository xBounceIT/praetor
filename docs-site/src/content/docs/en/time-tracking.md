---
title: Time tracking and recurring tasks
description: How to record time, review the week, and manage repeated work.
sidebar:
  order: 2
---

## Tracker

When tasks in a project share a name, the tracker logs time against the selected ID. When creating entries through REST or MCP, include `taskId` alongside `projectId` and `task`. Omitting the ID keeps name-based matching.

Use the tracker to record time spent on projects and tasks. In the updated interface, every
time entry requires a non-empty note. This applies to daily and weekly entry, duplication,
and note edits. In the weekly view, enter a day-specific note or use the weekly note as a
shared fallback. Recurring entries use the task notes, description, or name, in that order.
During the rollout window, existing REST and MCP integrations continue to accept entries
without notes.

Each entry should include period, project, task, description, and location when required.

By default, the system **Top Manager** role has the complete **Tracker (All)** scope (`timesheets.tracker_all.view/create/update/delete`). It can view, create, update, and delete entries for every user, including users outside its competence centers. Custom roles must be granted each global action explicitly.

In the tracker selectors, hover over a project or task to read its description without changing the selection. The tooltip appears only when the item has a description. During keyboard navigation, screen readers also announce the active option's description.

Before saving, verify that dates are correct and that the task belongs to the selected project. This keeps reports, totals, and costs consistent.

The tracker always allows entries on Saturdays, Sundays, and Italian holidays. When the daily total exceeds **8 hours**, or when any time is recorded on a weekend or Italian holiday, Praetor creates an overtime notification for the user's competence-center managers and all Top Managers. Each event is notified only once per user, date, and tracker source.

From the daily activity list you can **Duplicate** an existing entry: a dialog lets you pick one or more target days. Praetor always creates new entries with the same client, project, task, hours, notes, and location (`isPlaceholder` always `false`), appending them alongside whatever is already logged that day — including when the same project/task is already present. The source day cannot be selected. If some selected days already have that project/task, the dialog shows an informational warning but still allows confirmation. If only some dates succeed, the dialog keeps the failed dates selected for retry.

You can intentionally log identical entries. If a save fails, retry the unchanged draft in the open form. The weekly view retains unsuccessful cells. After closing the form, changing users, reloading or waiting 24 hours, check the calendar before submitting again.

For `POST /api/entries`, `PUT /api/entries/:id` and `DELETE /api/entries/:id`, send a fresh UUID v4 in `Idempotency-Key` for each new action. Retry the same request with that key within 24 hours from the same account. Praetor checks access again and returns the current entry or confirms deletion. Reusing a key for different input returns 409. Without a key each POST appends a row. PUT requires the original `version`. On DELETE, include `?version=7` for a record read at version 7 to reject stale deletions with 409. Legacy DELETE without a version remains unconditional within the caller’s scope.

Single-entry duration is capped at 24 hours: both `POST /api/entries` and `PUT /api/entries/:id` reject any `duration` greater than `24`. Split work across separate dates instead of recording impossibly long durations.

Projects whose end date is before today are considered expired in selectors, except jobs in **Perpetuo** status, which remain available even with a past end date. The server compares the entry date with the project end date: a historical entry within the project's valid period can be created or moved without an additional permission even when the project is expired today. `timesheets.expired_projects.create` is required only for entries after the project end date. Jobs in **In pausa** or **Terminato** status are always excluded from the tracker, weekly-view, and RIL selectors, and the server always rejects new entries or moves into those jobs. Existing entries can still be edited for non-catalog fields such as duration, notes, location, and placeholder state; **In pausa** or **Terminato** also blocks edits to entries already linked to that job and any catalog change into that job.

When an entry is edited, Praetor uses the API-returned `version` field to prevent concurrent overwrites. If the same entry was saved elsewhere meanwhile, `PUT /api/entries/:id` returns `409` and the entry must be reloaded before retrying.

The `timesheets.tracker_all.view` permission allows viewing every user's time entries without requiring the viewer to manage those users' competence centers. To make the correct user selectable, both the REST user list and `praetor_get_users_hierarchy` include every user; email addresses, HR details, and costs remain masked unless their dedicated permissions are also granted.

## Weekly view

The weekly view helps you quickly review hours across days. Use it to find missing days, duplicates, or entries assigned to the wrong project.

Each existing entry occupies its own row. The "New entry" row at the top is for creating new entries only; multiple rows with the same project and task on the same day are allowed.

The month total covers the month of the selected date. When you hide weekends, the on-screen week total still includes all seven days. The CSV totals only the exported days.

## RIL

The **RIL** page in Timesheets generates a monthly attendance statement from the selected user's time entries. It is available to users with **timesheets.ril.view**. You can choose the month and year and, for managed users, the collaborator to review.

Praetor retrieves entries with `GET /api/entries?purpose=ril` using inclusive `fromDate` and `toDate` filters for the full month, then builds an editable draft. Editing the RIL draft does not change the underlying time entries.

Your edits are saved automatically as a per-month draft, scoped to the selected user, and restored when you reopen or refresh the page. A small status indicator near the title shows when the draft is **saving** or **saved**. Drafts persist server-side via `GET`/`PUT`/`DELETE /api/ril-drafts/:monthKey`, so they follow you across devices. Use **Reset from timesheets** to discard the saved draft and regenerate the month from the current time entries. Automatically marked holiday rows stay highlighted but are editable; weekend rows are highlighted for quick scanning.

Only confirmed saves are restored on reload. If saving or resetting fails, keep the sheet open and select **Retry**. If the sheet changed in another session, copy your local edits before discarding them and reloading. Review the new month before reapplying those edits.

For every valid weekday, Praetor starts the draft with the configured default entrance and exit times, **09:00** and **18:00** by default, even when that day has no tracked entries. **Hours** and **PICAP** are recalculated from the editable entrance and exit values, subtracting the portion of the span that overlaps the configured lunch break starting at **13:00**. Italian holidays that fall Monday through Friday are marked with the configured holiday note code, `F` by default; weekend holidays are not marked. If timesheets contain tracker-generated overtime, the RIL row uses the tracked total only for that overtime day. For the **Location** (Trasferta) column, a per-weekday default from your user settings takes precedence when configured for that weekday; otherwise, if any entry for the day is not `remote`, the row uses the first Location option configured in RIL global settings, and if all entries are remote it uses the second.

The RIL summary (**Extra Hours**) and Excel export (**Ore Extra**) count all hours worked on Saturdays, Sundays, and Italian holidays. On each regular weekday, only time beyond **8 hours** counts. Shorter days and absences do not reduce overtime earned on other days.

When you manually edit a RIL row and it exceeds **8 hours** or contains work on a weekend or Italian holiday, Praetor creates an overtime notification with the manual RIL source. This is distinct from the tracker notification, but it is still deduplicated per user, date, and source.

You can set those per-weekday defaults under **Settings → RIL**: pick a default Trasferta value for each weekday (Monday through Friday), and Praetor pre-fills the matching rows when it generates your own RIL sheet. The list of selectable values comes from the RIL Location options configured by administrators in RIL global settings.

On their first sign-in, users who can view RIL receive a **Tip** notification reminding them to configure these preferences. The notification's **Set preferences** button opens **Settings → RIL** directly; the tip is created only once per account.

In the statement, **Notes** and **Location** use the option lists configured by administrators in RIL global settings. **Code** can be selected from `TR` business trip and `SD` hardship office.

For partial leave, select `P2` under **Notes** and enter your actual working hours and **Location**. For example, working from **09:00** to **13:00** adds one worked day and four hours to the summary and Excel export. The draft keeps those details when you reopen the month.

Before exporting, fill in **Start**, **End**, and **Location** for each regular weekday, including days with `P2`, and for any weekend or holiday you worked. On a regular weekday, full-day absence notes such as `P` (vacation) or `M` (sick leave) clear and disable these fields until you change the note. End time must follow start time on the same day, with some working time left after the break. Correct the listed days before exporting.

The **Export Excel** button creates a one-sheet `.xlsx` workbook named **Prospetto Presenze** with the RIL columns: Giorno, Entrata, Uscita, Ore, PICAP, Reperib. Telef., Note, Trasferta, Cod, and Commessa. The sheet shows **Dipendente** (employee), **Società** (company), and **MESE** (month) at the top, followed by the day grid and, at the bottom, the code legend (P, P2, M, F, TR, SD) and the monthly totals: **Giorni Lavorati**, **Ore Extra**, **Totale Ore**, **Totale PICAP**, and **Pausa Pranzo**.

## Recurring tasks

In the daily tracker, select the **Repeat task** icon at the top right of the form. Choose a frequency and an optional end date. **Apply** keeps your selection in the form and highlights the icon. Choose **Cancel**, press **Esc**, or click outside the popover to keep your previous selection. To remove the schedule from the draft, reopen the dialog and choose **Don’t repeat**. The schedule is saved when you select **Log Time**.

**Repeat task** requires permission to update the task. If setup fails after your hours are saved, the tracker warns you. Check the schedule without logging the hours again. A denied edit leaves placeholders intact.

In the recurring-task archive, filtering by client narrows the available projects. The client and project filters narrow the available tasks.

Recurring tasks generate repeated entries, such as weekly meetings or periodic administrative work.

When configuring a recurrence, check frequency, start date, optional end date, and description. If a recurrence is no longer needed, disable it instead of creating duplicate manual entries. To remove the end date, select **Edit**, clear **End Date** and select **Update**. Clearing only the end date keeps existing placeholders.

### Template model

Each recurring template is defined on a project task and includes:

- `recurrencePattern`: `daily`, `weekly`, `monthly`, or the custom patterns `monthly:first:<dow>`, `monthly:second:<dow>`, `monthly:third:<dow>`, `monthly:fourth:<dow>`, `monthly:last:<dow>` (with `<dow>` = 0 Sunday … 6 Saturday).
- `recurrenceStart`: the date occurrences begin from.
- `recurrenceEnd` (optional): when set, generation stops on this date. The end date can be the same as or later than the start date. When you edit one date, Praetor checks it against the other saved date.
- `recurrenceDuration`: the default duration (in hours) of each generated entry. Enter 0 to 24 hours. Praetor rounds to the nearest hundredth of an hour (for example, 1.125 becomes 1.13).

For `monthly` recurrences, if the start-date day does not exist in a shorter month, the occurrence is generated on that month's final day.

Sundays, Saturdays (when the _Treat Saturday as holiday_ setting is enabled), and Italian holidays are always skipped.

For recurring tasks, Praetor generates dates up to the project end date even when processing a historical range. Later dates are skipped unless the role has `timesheets.expired_projects.create`. Recurrences linked to jobs in **In pausa** or **Terminato** status are always skipped.

### Server-side generation

Recurring entries are materialized on the server via `POST /api/entries/recurring/generate`. The body requires `fromDate` and `toDate` in `YYYY-MM-DD` format; an optional `userId` can be supplied (it requires the competence-center management link or the `timesheets.tracker_all.create` permission for the target user).

```json
{
  "fromDate": "2026-01-01",
  "toDate": "2026-01-14"
}
```

The endpoint is idempotent and safe for overlapping generation requests: re-running it with the same window does not create duplicates, since existing `(date, project, task)` tuples are skipped. The response reports `generatedCount`, `skippedExistingCount`, and the list of created entries.

To prevent accidentally huge generations, the server caps the window at 366 days per call.

The required permission is `timesheets.recurring.create`.

### Cleaning up generated entries

Bulk cleanup of recurring entries uses `DELETE /api/entries` with `projectId`, `task`, and, when needed, `futureOnly` or `placeholderOnly`. A role with only `timesheets.recurring.delete` can delete placeholder entries generated from recurrences only: the server always applies `placeholderOnly=true` in that case. Deleting real non-placeholder entries requires `timesheets.tracker.delete` in the assigned scope, or `timesheets.tracker_all.delete` for full scope.

To limit cleanup to one of several tasks with the same name, include `taskId` in the request.

When you only clear the end date, the tracker uses `POST /api/entries/recurring/generate` to fill missing dates. For other schedule edits it uses `POST /api/entries/recurring/refresh` with `taskId`, `fromDate` and `toDate`. Cleanup and regeneration share a transaction. If refresh is denied or fails, the saved schedule remains in place and existing placeholders are preserved. Editors with `projects.tasks_all.update` can refresh unassigned tasks within their deletion scope. Only assignees receive generated placeholders. For entries without a task ID, cleanup and generation use the lowest matching task ID for that project and name, just like reports.

Saving an unchanged schedule leaves corrections in place. Refresh and placeholder-only cleanup preserve revised entries, including older rows whose placeholder flag survived a manual edit. Explicit deletion of all or future entries still includes those rows within the authorized scope. Reuse the same `Idempotency-Key` for a retry of generation, refresh or cleanup within 24 hours. A keyed cleanup requires the exact `taskId`. A generation replay acknowledges the original operation with `replayed: true` and no new entries. Reload to see current rows.

To stop a schedule, open its confirmation again if any entry or the task has changed. The app reads a revision from `GET /api/entries/recurring/stop/{id}` and uses it with a new `Idempotency-Key` on `POST /api/entries/recurring/stop`. A retry uses the original key and revision. The task change and the selected cleanup commit together. The app sends the browser’s IANA time zone in the `timeZone` query parameter and confirmation body. Use the same zone for both requests. Reopen the confirmation if the local date or zone changes. Bulk cleanup with `futureOnly=true` also accepts `timeZone`. Omitting it uses the server’s local date. **Only Stop Recurrence** removes only unedited placeholders dated today or later. **Delete Today & Future** includes today and preserves all earlier entries. The other two options also remove logged hours within your deletion scope and require tracker deletion permission.
