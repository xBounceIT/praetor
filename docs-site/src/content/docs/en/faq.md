---
title: FAQ and troubleshooting
description: Quick answers to common issues while using Praetor.
sidebar:
  order: 8
---

## I cannot see a module

Module visibility depends on role permissions and some global settings. Ask an administrator to check the assigned role and module availability.

## I cannot save a document

Check required fields, numeric values, and dates. In forms, required fields are marked with a red asterisk (*) next to the label. In commercial documents, also verify that rows, quantities, prices, and records are complete.

## Totals are not what I expected

Review discounts, discount type, units, quantities, and unit price. If the document was generated from another document, also check the source link.

## The session expired

Sign in again. Sessions expire to protect data when the application is left idle.

## Database initialization stops

To upgrade from v0.14.0 to v0.14.1, keep the existing database, volumes and secrets. After stopping writes and verifying your backup, start the new version. Praetor applies pending migrations automatically before accepting requests. If startup stops, check the logs, correct the cause and restart the same version. Never clear the migration ledger. Only a fresh installation needs an empty database and creates the first administrator.

## Is technical documentation still available?

Yes. The Swagger API documentation is available at `/docs/api`.
