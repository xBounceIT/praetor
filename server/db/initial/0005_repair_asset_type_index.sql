-- An interrupted concurrent build in 0001 can leave an invalid index that
-- CREATE INDEX IF NOT EXISTS skips on retry. Only rebuild that index, before
-- serving writes, in the same transaction as the migration ledger entry.
DO $$
DECLARE
  usable boolean;
BEGIN
  SELECT i.indisvalid AND i.indisready INTO usable
  FROM pg_index i
  WHERE i.indexrelid = 'public.idx_internal_assets_type'::regclass
    AND i.indrelid = 'public.internal_assets'::regclass
    AND i.indnatts = 1 AND i.indpred IS NULL
    AND pg_get_indexdef(i.indexrelid, 1, true) = 'type';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unexpected definition of idx_internal_assets_type';
  ELSIF NOT usable THEN
    REINDEX INDEX public.idx_internal_assets_type;
  END IF;
END $$;
