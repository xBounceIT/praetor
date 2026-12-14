-- Editable defaults belong to the inventory only. They are unrelated to the commercial catalog.
INSERT INTO inventory_options(id,kind,name) VALUES
  ('pc','type','PC'), ('phone','type','Telefono'), ('monitor','type','Monitor'), ('sim','type','SIM'),
  ('office','type','Licenza Office'), ('server','type','Server'), ('nas','type','NAS'), ('ups','type','UPS'),
  ('other','type','Altro')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Append one placement snapshot per transition, including automatic release via ON DELETE SET NULL.
-- The first row needs its parent already inserted. A release must advance the version before UPDATE.
CREATE FUNCTION record_asset_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.placement, OLD.user_id, OLD.recipient_id, OLD.destination, OLD.effective_on)
      IS NOT DISTINCT FROM (NEW.placement, NEW.user_id, NEW.recipient_id, NEW.destination, NEW.effective_on)
    THEN RETURN NEW;
    END IF;
    IF NEW.version = OLD.version THEN
      NEW.version := OLD.version + 1;
      NEW.effective_on := CURRENT_DATE;
    END IF;
  END IF;

  INSERT INTO asset_history(asset_id, version, placement, user_id, recipient_id, destination, effective_on, actor_id)
  VALUES (NEW.id, NEW.version, NEW.placement, NEW.user_id, NEW.recipient_id, NEW.destination,
          NEW.effective_on, NULLIF(current_setting('praetor.inventory_actor', true), ''));
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER asset_initial_placement AFTER INSERT ON internal_assets
FOR EACH ROW EXECUTE FUNCTION record_asset_placement();
--> statement-breakpoint
CREATE TRIGGER asset_placement_change BEFORE UPDATE ON internal_assets
FOR EACH ROW EXECUTE FUNCTION record_asset_placement();
--> statement-breakpoint
INSERT INTO role_permissions(role_id, permission)
SELECT r.id, p.permission FROM roles r CROSS JOIN (VALUES
  ('inventory.assets.view'), ('inventory.assets.create'), ('inventory.assets.update'),
  ('inventory.catalog.update'),
  ('inventory.subscriptions.view'), ('inventory.subscriptions.create'), ('inventory.subscriptions.update')
) AS p(permission)
WHERE r.is_system AND r.id IN ('manager', 'top_manager')
ON CONFLICT DO NOTHING;
