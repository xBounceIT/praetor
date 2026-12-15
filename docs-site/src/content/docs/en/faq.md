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

This release requires an empty PostgreSQL database. First startup creates the schema and administrator. On restart, Praetor checks the ledger and skips recorded migrations. If the database belongs to a previous release, keep its data and volumes intact and configure a new database. Never clear the ledger. After an interrupted startup, check the logs, correct the cause and restart the same version.

## Is technical documentation still available?

Yes. The Swagger API documentation is available at `/docs/api`.
