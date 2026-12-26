-- Add columns before setting volatile defaults to avoid rewriting either document table.
-- Untouched legacy rows derive their instance from the original table and key until first update.
ALTER TABLE invoices ADD COLUMN instance_id uuid, ADD COLUMN write_version uuid;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN instance_id uuid, ADD COLUMN write_version uuid;
--> statement-breakpoint
ALTER TABLE invoices ALTER COLUMN instance_id SET DEFAULT gen_random_uuid(), ALTER COLUMN write_version SET DEFAULT gen_random_uuid();
--> statement-breakpoint
ALTER TABLE sales ALTER COLUMN instance_id SET DEFAULT gen_random_uuid(), ALTER COLUMN write_version SET DEFAULT gen_random_uuid();
--> statement-breakpoint
CREATE FUNCTION customer_document_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.instance_id := COALESCE(OLD.instance_id, md5(TG_TABLE_NAME || ':' || OLD.id)::uuid);
  NEW.write_version := gen_random_uuid();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sales_stamp BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION customer_document_stamp();
--> statement-breakpoint
CREATE TRIGGER invoices_stamp BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION customer_document_stamp();
--> statement-breakpoint
-- Header writes already stamp line replacements. Include independent FK and supplier link updates.
CREATE FUNCTION customer_line_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'invoice_items' THEN
    UPDATE invoices SET write_version = DEFAULT WHERE id = NEW.invoice_id;
  ELSE
    UPDATE sales SET write_version = DEFAULT WHERE id = NEW.sale_id;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER invoice_product_stamp AFTER UPDATE OF product_id ON invoice_items
FOR EACH ROW WHEN (NEW.product_id IS DISTINCT FROM OLD.product_id) EXECUTE FUNCTION customer_line_stamp();
--> statement-breakpoint
CREATE TRIGGER sale_supplier_stamp AFTER UPDATE OF supplier_sale_id, supplier_sale_item_id, supplier_sale_supplier_name ON sale_items
FOR EACH ROW WHEN (NEW.* IS DISTINCT FROM OLD.*) EXECUTE FUNCTION customer_line_stamp();
