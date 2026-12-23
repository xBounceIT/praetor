-- PostgreSQL only supports normalize() on UTF-8. Retain the 0002 index
-- and its original case rules on databases using another server encoding.
DO $$
BEGIN
  IF current_setting('server_encoding') <> 'UTF8' THEN
    RETURN;
  END IF;

  -- Prevent writes between inspecting the old directory and installing its guard.
  LOCK TABLE public.client_classifications IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (
    SELECT 1 FROM public.client_classifications
    GROUP BY lower(normalize(trim(name), NFD)) HAVING count(*) > 1
  ) THEN
    DROP INDEX public.idx_client_classifications_name;
    CREATE UNIQUE INDEX "idx_client_classifications_name" ON public.client_classifications
      USING btree (lower(normalize(trim("name"), NFD)));
    RETURN;
  END IF;

  -- Intermediate builds may already contain equivalent names. Keep their unique
  -- index, exact labels and client links. Enforce the new rule on future writes.
  CREATE INDEX idx_client_classifications_lookup ON public.client_classifications
    (lower(normalize(trim(name), NFD)));
  CREATE FUNCTION public.guard_classification_name() RETURNS trigger LANGUAGE plpgsql AS $guard$
  DECLARE
    label text := lower(normalize(trim(NEW.name), NFD));
  BEGIN
    IF TG_OP = 'UPDATE' AND NEW.name = OLD.name THEN
      RETURN NEW;
    END IF;
    -- Serialize equivalent writes before reading the latest committed rows.
    PERFORM pg_advisory_xact_lock(hashtext('praetor:classification'), hashtext(label));
    IF EXISTS (
      SELECT 1 FROM public.client_classifications
      WHERE lower(normalize(trim(name), NFD)) = label AND id <> NEW.id
    ) THEN
      RAISE unique_violation USING CONSTRAINT = 'idx_client_classifications_name';
    END IF;
    RETURN NEW;
  END;
  $guard$;
  CREATE TRIGGER classification_name_guard BEFORE INSERT OR UPDATE OF name
    ON public.client_classifications FOR EACH ROW
    EXECUTE FUNCTION public.guard_classification_name();
END $$;
