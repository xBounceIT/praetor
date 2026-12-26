ALTER TABLE "time_entries" ADD COLUMN "manually_edited" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Legacy versions cannot distinguish human corrections from automatic repricing.
-- Keep ambiguous rows rather than silently dropping a possible correction.
UPDATE time_entries SET manually_edited = true WHERE is_placeholder AND version > 1;
