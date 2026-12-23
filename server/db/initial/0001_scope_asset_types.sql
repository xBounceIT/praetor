-- Build the lookup for the backfill and FK checks without blocking asset writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_internal_assets_type" ON "internal_assets" USING btree ("type");
--> statement-breakpoint
ALTER TABLE "inventory_options" ADD COLUMN "scope" varchar(20);
--> statement-breakpoint
DROP INDEX "idx_inventory_options_name";
--> statement-breakpoint
-- Keep the built-in IDs in their original register. For custom types infer the
-- register from current assignments, including transfers in internal stock.
WITH usage AS (
  SELECT type, bool_or(placement = 'personal') AS personal, bool_or(placement <> 'personal') AS internal
  FROM internal_assets GROUP BY type
)
UPDATE inventory_options o SET scope = CASE
  WHEN o.id IN ('server','nas','ups') THEN 'internal'
  WHEN o.id IN ('pc','phone','monitor','sim','office') THEN 'personal'
  WHEN o.id IN (SELECT type FROM usage WHERE internal AND NOT personal) THEN 'internal'
  ELSE 'personal' END
WHERE kind = 'type';
--> statement-breakpoint
-- Split shared types, including "Other" and unused custom types whose intended
-- register cannot be inferred. Preserve inactive status. Remap only references
-- in the other register. Bumping their versions invalidates old edit forms and
-- the placement trigger ignores changes to type alone.
WITH copies AS (
  INSERT INTO inventory_options (id, kind, name, active, version, scope)
  SELECT 'opt_' || gen_random_uuid(), 'type', o.name, o.active, o.version,
    CASE o.scope WHEN 'personal' THEN 'internal' ELSE 'personal' END
  FROM inventory_options o
  WHERE o.kind = 'type' AND (
    o.id = 'other'
    OR EXISTS (SELECT FROM internal_assets a WHERE a.type = o.id
      AND (a.placement = 'personal') <> (o.scope = 'personal'))
    OR (o.id NOT IN ('pc','phone','monitor','sim','office','server','nas','ups')
      AND NOT EXISTS (SELECT FROM internal_assets a WHERE a.type = o.id))
  )
  RETURNING id, name, scope
)
UPDATE internal_assets a SET type = c.id, version = a.version + 1
FROM copies c JOIN inventory_options o ON o.kind = 'type' AND o.name = c.name
WHERE a.type = o.id AND (a.placement = 'personal') = (c.scope = 'personal');
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_inventory_options_name" ON "inventory_options" USING btree ("kind",(coalesce("scope", '')),lower(trim("name")));
--> statement-breakpoint
ALTER TABLE "inventory_options" ADD CONSTRAINT "option_scope" CHECK (("inventory_options"."kind" = 'type' AND "inventory_options"."scope" IS NOT NULL AND "inventory_options"."scope" IN ('personal','internal')) OR ("inventory_options"."kind" <> 'type' AND "inventory_options"."scope" IS NULL));
