CREATE TABLE "asset_archive" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"batch_id" varchar(50) NOT NULL,
	"actor_id" varchar(50) NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" varchar(100) NOT NULL,
	"employee" varchar(255),
	"effective_on" date,
	"returned_on" date,
	CONSTRAINT "archive_period" CHECK ("asset_archive"."returned_on" >= "asset_archive"."effective_on")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_asset_archive_event" ON "asset_archive" USING btree (lower(trim("code")),lower(trim(coalesce("employee", ''))),(coalesce("effective_on", '-infinity'::date)),(coalesce("returned_on", '-infinity'::date)));--> statement-breakpoint
CREATE INDEX "idx_asset_archive_recorded" ON "asset_archive" USING btree ("recorded_at","id");