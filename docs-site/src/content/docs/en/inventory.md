---
title: Inventory
description: Track assignments, transfers, user flags, warranties and subscription costs.
---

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
