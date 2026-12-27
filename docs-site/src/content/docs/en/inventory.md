---
title: Inventory
description: Track assignments, transfers, user flags, warranties and subscription costs.
---

Use the column header filters to search and select values across all pages. **Alerts** groups warranty and subscription dates by urgency. The **Flags** column opens all selections for that person. On small screens, scroll horizontally within the table and use **Configuration** (settings icon) to manage catalogs. Tap a shortened text value or activate it using the keyboard to read it in full.

If you restore the original location, assignee or recipient before saving, the original date returns and history stays unchanged. If you select a different date yourself, saving records a movement on that date.

## User assets

Open **Inventory → User assets** and select **New asset**. Enter a unique asset ID. PCs, phones, SIMs, monitors and Office licenses share one register. Use **Configuration → User asset types** to add more categories. Search by ID, model or serial number and filter by type, assignee or warranty date.

Select an enabled Praetor account in your scope or leave the asset **Available**. To issue, reassign or return equipment, edit the assignee, check the effective date and save. **History** shows the previous and new placement, effective date and person who recorded the change. Names outside your scope are hidden. Removing an account automatically releases its equipment.

Record whether a computer includes OS and Office licenses. To track an assigned Office license individually, register it as an asset. Never enter product keys in notes or other fields.

### Flags by user

Use **Configuration → Flag catalog** to add or rename options. Open **Flags by user**, select a person and toggle each flag independently, even if they have no assets. You can also select a name in the table. Deactivating a catalog option preserves existing selections and locks changes until reactivation. Flags create no subscriptions or costs.

## Imported history

Open **Imported history** from **User assets** or **Internal assets**. Search by code or person. The latest imports appear first. Reading requires asset view and history permissions and visibility of all people because historical names can refer to former employees without accounts. Importing also requires asset creation permission.

Choose **Import history** and paste up to 200 tab-separated spreadsheet rows without a header. Use these four columns in order.

| Asset code | Person | Assigned on | Returned on |
| --- | --- | --- | --- |
| PC-037 | Ada Rossi | 2019-03-01 | |
| MON-021 | | | |

In a double-quoted cell, use two consecutive double quotes to include one in the text. A tab, line break or other control character inside a cell blocks the entire import. Correct the indicated cell in the draft and try again.

Only the code is required. Leave unknown dates blank. An unknown return date implies nothing about current assignments. Invalid dates or a return before assignment reject the whole batch. Select **Import rows** to confirm. Matching code, person and dates count as duplicates. Case and surrounding spaces are ignored.

The archive is separate from live movements. Codes may exist only here. Importing never creates or reactivates accounts or changes assets, availability, assignments or totals. The importer and time of import are recorded separately from asset dates.

Use GET and POST on `/api/inventory/archive` or MCP tools `praetor_list_asset_archive` and `praetor_import_asset_archive`. Send `{"rows":[{"code":"PC-037","employee":"Ada Rossi","effectiveOn":"2019-03-01","returnedOn":null}]}`. Omit unknown dates or send `null`.

## Internal assets

Use **Configuration → Internal asset types** for shared or transferred equipment such as servers, NAS devices and UPS units. Select **Internal use** and enter a location for shared equipment. To transfer an asset, create an organization in **Configuration → Recipients**, edit the asset, choose **Transferred** and select the recipient. The register, filter and asset editor show the current recipient name. History preserves the name at transfer time even after renaming or deactivation.

To move an asset between **User assets** and **Internal assets**, change its placement and select a type from the destination register. Its ID and history stay the same.

## Manage asset types

Open **Configuration** in the relevant register. Both catalogs can use the same name independently. Choose 5, 10, 20 or 50 rows per page and use the arrows to navigate. **Search types** filters the entire register by name as you type.

Select **Add** to enter a name in a new row at the top of the first page. The search stays visible even if the name does not match the filter. Choose **Rename** to edit an existing row. Select **Save** or press Enter to confirm, or use **Cancel** or Escape to return to the list. If the search is unchanged, you return to the previous page.

**Delete** requires confirmation. If the type is in use, assign another type to every linked asset first, including transferred equipment. Ask someone with access to update assets outside your visibility. Previously disabled types retain their links. You can rename them, reactivate them or delete them once unused.

## Subscriptions

Changing the language preserves your filters. At midnight in your device’s local time, the table updates expiry labels and the rows matching your filters. Reloading the page applies your default view or, if you have no default view, the active subscriptions filter.

Enter the product, supplier and billing frequency. **Perpetual** licenses have a one-time cost and no expiry date. **Fixed term** requires an end date. **Auto-renewing** lets you enter the next renewal date when known. Purchase references and amounts are optional. Update dates manually after renewal or deactivate a discontinued service.

The initial list shows active subscriptions. Totals include known costs for all active entries, grouped by frequency regardless of list filters. A dash means no amount was recorded. Passing the renewal date does not automatically deactivate a service. Dates before today are expired. The next 30 days include today and day 30. The same filters apply to warranties. No accounting entries or notifications are generated.

## Access

Manager and Top Manager receive the initial permissions. Use **Administration → Roles** to grant separate read, create and update access for assets and subscriptions. Flag changes also require `inventory.assets.flags`. With asset read access, separate actions allow adding, editing or removing types in each register. Catalog update controls recipients and flag definitions. People follow the existing user directory scope.

### Read-only personal access

In **Administration → Roles → Edit permissions → Inventory**, grant only view access to **Own assigned assets and personal flags only** (`inventory.own_assets.view`). Assign the role to the intended accounts. Existing roles do not receive this permission automatically. Check the active session role or the role associated with the token. If it also includes `inventory.assets.view`, the management view takes precedence. Subscription access is independent.

With personal access only, open **Inventory → My assets** for your selected flags and current assignments. Inactive flags remain marked. This page excludes other people, available stock, history, notes, purchases and costs. Reassigned equipment moves to its new holder. Returning to the window also refreshes the page.

Use `GET /api/inventory/me/assets` and `GET /api/inventory/me/assets/{id}`. The list includes selected flags even without equipment and returns up to 50 assets per page. Pass `nextOffset` as `offset` to continue. The authenticated session or token determines the account. A user filter can only narrow the result.

## Inventory through MCP

With personal access only, use `praetor_list_assets` and `praetor_get_asset` for your equipment and `praetor_inventory_directory` with `kind: "flag"` for your flags. These limits also apply to full-scope tokens. History, other directories and changes require management permissions.

Tools at `/api/mcp` use the current permissions of the role bound to the token and the same visibility rules as the UI. A read-only token permits queries only. Purchase amounts follow read access to the relevant register. The directory excludes salaries and hourly costs.

| Action | Tools |
| --- | --- |
| Search assets, retrieve a record and read its history | `praetor_list_assets`, `praetor_get_asset`, `praetor_asset_history` |
| Create or replace an asset and record a movement | `praetor_save_asset`, `praetor_move_asset` |
| Search by product or supplier, read or save a subscription | `praetor_list_subscriptions`, `praetor_save_subscription` |
| Find people and catalog entries, save an option or change a personal flag | `praetor_inventory_directory`, `praetor_save_inventory_option`, `praetor_delete_asset_type`, `praetor_set_user_flag` |

Use `search` or `id` in lists. Pages default to 25 items, up to 50 with `limit`. Pass `nextOffset` as `offset` until it is null. Use `expiry` with `expired`, `soon`, `later` or `none` for warranties and subscriptions. Set `active` to `true` for active subscriptions only. Asset filters include `placement`, `type`, `userId`, `recipientId` and `available` for available or assigned personal assets. For transfers, `search` matches the current `recipientName`. The `destination` field keeps the original name.

Look up IDs using the directory with `kind` set to `people`, `type`, `flag` or `recipient`. Omit `target` to create. For replacements, supply the current `id` and `version` in `target` and send the complete record. Omitted optional fields are cleared. Read the current version again after a conflict.

For asset types, always supply `scope` as `personal` or `internal` when querying the directory or saving an option. After confirmation, use `praetor_delete_asset_type` with `scope` and `target` to delete an unused type. When changing registers with `praetor_move_asset`, include the new `type`.

For REST, use `GET /api/inventory/types?scope=personal&limit=10&offset=0` for the paginated catalog. The optional `search` parameter matches part of the name before counting and paging. Supply the same `scope` to `GET /api/inventory/assets` for the register and its types. Include `scope` in the request body when creating, editing or deleting types at `/api/inventory/options`. Send `version` when updating or deleting at `/{id}`. A `409 typeInUse` error leaves the type and assets unchanged.

To move an asset while retaining all other details, call `praetor_move_asset` with `target`, `effectiveOn` in `YYYY-MM-DD` format and `placement`. Use `personal` with `userId` to assign or omit the person to release. Use `internal` with an optional `destination` for shared equipment or `transferred` with `recipientId` to transfer it. To set a personal flag, send `userId`, `flagId` and `enabled`. Changes use the REST operations with their validation, audit and movement history.

## Retrying a save

If the connection drops during a save, retry in the same open form without changing the data. The app reuses the operation ID. A new form starts a new operation, even for an identical subscription.

For every inventory write, supply a UUID v4 in the REST `Idempotency-Key` header or MCP `idempotencyKey` field. Use one key per operation, including each bulk item. Preserve the original payload, version and row order on retry. For 24 hours, the same account can repeat a successful operation after access checks without applying it again. Acknowledgments identify the earlier operation. Refresh to see current data. Reusing a key with different input returns 409. Without a key or after expiry, check the current state before resubmitting.

For flags, send the person's `flagVersions[flagId]` from the directory as `version`, using 0 if missing. Omitting it allows an unconditional change. On a stale version, reload and review before starting a new operation. For an asset move, use `praetor_move_asset` or PUT with `placementOnly: true`, the current version, placement fields and any new type. Other fields remain unchanged.
