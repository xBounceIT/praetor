-- PostgreSQL only supports normalize() on UTF-8. Retain the 0002 index
-- and its original case rules on databases using another server encoding.
DO $$
BEGIN
  IF current_setting('server_encoding') = 'UTF8' THEN
    DROP INDEX public.idx_client_classifications_name;
    CREATE UNIQUE INDEX "idx_client_classifications_name" ON public.client_classifications
      USING btree (lower(normalize(trim("name"), NFD)));
  END IF;
END $$;
