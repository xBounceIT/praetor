---
title: Inventory
description: Track assignments, transfers, user flags, warranties and subscription costs.
---

Use the column header filters to search and select values across all pages. **Alerts** groups warranty and subscription dates by urgency. The **Flags** column opens all selections for that person. On small screens, scroll horizontally within the table and use **Actions** to manage catalogs. Tap a shortened text value or activate it using the keyboard to read it in full.

## User assets

Open **Inventory → User assets** and select **New asset**. Enter a unique asset ID. PCs, phones, SIMs, monitors and Office licenses share one register. Use **Types** to add more categories. Search by ID, model or serial number and filter by type, assignee or warranty date.

Select an enabled Praetor account in your scope or leave the asset **Available**. To issue, reassign or return equipment, edit the assignee, check the effective date and save. **History** shows the previous and new placement, effective date and person who recorded the change. Names outside your scope are hidden. Removing an account automatically releases its equipment.

Record whether a computer includes OS and Office licenses. To track an assigned Office license individually, register it as an asset. Never enter product keys in notes or other fields.

### User flags

Use **Configure flags** to add or rename options. Open **User flags**, select a person and toggle each flag independently, even if they have no assets. You can also select a name in the table. Deactivating a catalog option preserves existing selections and locks changes until reactivation. Flags create no subscriptions or costs.

## Internal assets

Select **Internal use** and enter a location for shared equipment. To transfer an asset, create an organization in **Recipients**, edit the asset, choose **Transferred** and select the recipient. History preserves the name at transfer time even after renaming or deactivation.

Change an asset’s placement to move it between views while keeping its ID and history. No customer, project or placeholder user is required.

## Subscriptions

Enter the product, supplier and billing frequency. **Perpetual** licenses have a one-time cost and no expiry date. **Fixed term** requires an end date. **Auto-renewing** lets you enter the next renewal date when known. Purchase references and amounts are optional. Update dates manually after renewal or deactivate a discontinued service.

The initial list shows active subscriptions. Totals include known costs for all active entries, grouped by frequency regardless of list filters. A dash means no amount was recorded. Passing the renewal date does not automatically deactivate a service. Dates before today are expired. The next 30 days include today and day 30. The same filters apply to warranties. No accounting entries or notifications are generated.

## Access

Manager and Top Manager receive the initial permissions. Use **Administration → Roles** to grant separate read, create and update access for assets and subscriptions. Updating assets also allows user flag changes. Managing types, recipients and flag definitions requires catalog update and asset read access. People follow the existing user directory scope.

## Inventory through MCP

Tools at `/api/mcp` use the current permissions of the role bound to the token and the same visibility rules as the UI. A read-only token permits queries only. Purchase amounts follow read access to the relevant register. The directory excludes salaries and hourly costs.

| Action | Tools |
| --- | --- |
| Search assets, retrieve a record and read its history | `praetor_list_assets`, `praetor_get_asset`, `praetor_asset_history` |
| Create or replace an asset and record a movement | `praetor_save_asset`, `praetor_move_asset` |
| Search by product or supplier, read or save a subscription | `praetor_list_subscriptions`, `praetor_save_subscription` |
| Find people and catalog entries, save an option or change a personal flag | `praetor_inventory_directory`, `praetor_save_inventory_option`, `praetor_set_user_flag` |

Use `search` or `id` in lists. Pages default to 25 items, up to 50 with `limit`. Pass `nextOffset` as `offset` until it is null. Use `expiry` with `expired`, `soon`, `later` or `none` for warranties and subscriptions. Set `active` to `true` for active subscriptions only. Asset filters include `placement`, `type`, `userId`, `recipientId` and `available` for available or assigned personal assets.

Look up IDs using the directory with `kind` set to `people`, `type`, `flag` or `recipient`. Omit `target` to create. For replacements, supply the current `id` and `version` in `target` and send the complete record. Omitted optional fields are cleared. Read the current version again after a conflict.

To move an asset while retaining all other details, call `praetor_move_asset` with `target`, `effectiveOn` in `YYYY-MM-DD` format and `placement`. Use `personal` with `userId` to assign or omit the person to release. Use `internal` with an optional `destination` for shared equipment or `transferred` with `recipientId` to transfer it. To set a personal flag, send `userId`, `flagId` and `enabled`. Changes use the REST operations with their validation, audit and movement history.
