-- Keep personal quote requests readable and writable only by active super-admins.
DROP POLICY IF EXISTS quote_requests_admin_read ON public.quote_requests;
CREATE POLICY quote_requests_admin_read
  ON public.quote_requests
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS quote_requests_admin_update ON public.quote_requests;
CREATE POLICY quote_requests_admin_update
  ON public.quote_requests
  FOR UPDATE
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Use the canonical role/access-expiry check already used by admin policies.
CREATE OR REPLACE FUNCTION public.create_quote_access_link(p_quote_id uuid)
RETURNS TABLE (access_token text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public, extensions
AS $$
DECLARE
  raw_token text;
  token_expiry timestamptz;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration';
  END IF;

  PERFORM 1 FROM public.quote_requests WHERE id = p_quote_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de devis introuvable';
  END IF;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  token_expiry := now() + interval '14 days';
  UPDATE public.quote_requests
  SET access_token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex'),
      access_token_expires_at = token_expiry
  WHERE id = p_quote_id;

  RETURN QUERY SELECT raw_token, token_expiry;
END;
$$;
REVOKE ALL ON FUNCTION public.create_quote_access_link(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_quote_access_link(uuid) TO authenticated;
