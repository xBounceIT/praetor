CREATE TABLE "client_classifications" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	CONSTRAINT "chk_client_classifications_name" CHECK (length(trim("client_classifications"."name")) > 0)
);
--> statement-breakpoint
-- Stable identifiers keep existing links and the default valid across renames.
INSERT INTO client_classifications (id, name) VALUES
  ('black-list', 'Black List'),
  ('cliente', 'Cliente'),
  ('cliente-mediato', 'Cliente Mediato'),
  ('contatto', 'Contatto'),
  ('lead', 'Lead'),
  ('partner', 'Partner')
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- A constant default also covers existing clients without rewriting their rows.
ALTER TABLE "clients" ADD COLUMN "classification_id" varchar(50) DEFAULT 'lead' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_client_classifications_name" ON "client_classifications" USING btree (lower(trim("name")));--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_classification_id_client_classifications_id_fk" FOREIGN KEY ("classification_id") REFERENCES "client_classifications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_clients_classification" ON "clients" USING btree ("classification_id");
