-- Partners may work only on reservations explicitly assigned to their account.
-- Reservation phone values are never exposed through partner-facing reads.

CREATE OR REPLACE FUNCTION public.mask_partner_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_value text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_prefix text := '';
BEGIN
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  IF length(v_digits) < 3 THEN
    RETURN '••••';
  END IF;

  IF left(v_value, 1) = '+' THEN
    v_prefix := '+' || left(v_digits, least(3, length(v_digits) - 2));
  ELSIF left(v_value, 2) = '00' THEN
    v_digits := substr(v_digits, 3);
    IF length(v_digits) < 3 THEN
      RETURN '••••';
    END IF;
    v_prefix := '+' || left(v_digits, least(3, length(v_digits) - 2));
  ELSIF length(v_digits) = 10 AND left(v_digits, 1) = '0' THEN
    -- Convert the common local Madagascar format (0XX...) to its +261 prefix.
    v_prefix := '+261';
  END IF;

  RETURN v_prefix || ' ••••••' || right(v_digits, 2);
END;
$function$;
REVOKE ALL ON FUNCTION public.mask_partner_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mask_partner_phone(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.partner_can_manage_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND (
      public.is_super_admin()
      OR (
        public.has_active_partner_access()
        AND EXISTS (
          SELECT 1
          FROM public.reservations r
          WHERE r.id = p_reservation_id
            AND r.partner_user_id = auth.uid()
        )
      )
    );
$function$;
REVOKE ALL ON FUNCTION public.partner_can_manage_reservation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_can_manage_reservation(uuid) TO authenticated;

-- DISTINCT makes the view itself non-updatable (the reservation id is unique,
-- so this does not change its row set). Its owner performs the base-table read,
-- but the predicate explicitly limits every row to this active assigned partner.
CREATE OR REPLACE VIEW public.partner_safe_reservations
WITH (security_barrier = true)
AS
SELECT DISTINCT
  r.id,
  r.reference,
  r.vehicle_id,
  r.partner_user_id,
  r.booking_group_id,
  r.manual_discount_type,
  r.manual_discount_value,
  r.manual_discount_amount,
  r.customer_name,
  public.mask_partner_phone(r.customer_phone) AS customer_phone,
  public.mask_partner_phone(r.whatsapp_phone) AS whatsapp_phone,
  r.customer_email,
  r.customer_address,
  r.customer_license,
  r.customer_cin,
  r.start_at,
  r.end_at,
  r.days,
  r.total_amount,
  r.deposit_amount,
  r.daily_rate,
  r.rate_12h,
  r.rate_24h,
  r.distance_band,
  r.payment_method,
  r.payment_status,
  r.status,
  r.with_driver,
  r.trip_from,
  r.trip_to,
  r.delivery_fee,
  r.recovery_fee,
  r.chauffeur_fee,
  r.notes,
  r.created_at
FROM public.reservations r
WHERE auth.uid() IS NOT NULL
  AND r.partner_user_id = auth.uid()
  AND public.has_active_partner_access();

REVOKE ALL ON TABLE public.partner_safe_reservations FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.partner_safe_reservations FROM authenticated;
GRANT SELECT ON TABLE public.partner_safe_reservations TO authenticated;

-- Partners no longer read the base reservation table. A user who also has a
-- chauffeur record must not regain raw customer phones through the chauffeur
-- policy; super-admin access remains available here.
DROP POLICY IF EXISTS reservations_read_scoped ON public.reservations;
CREATE POLICY reservations_read_scoped ON public.reservations
  FOR SELECT TO authenticated
  USING ((SELECT public.is_super_admin()));

CREATE OR REPLACE FUNCTION public.is_partner_account_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.account_profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'partner'
  );
$function$;
REVOKE ALL ON FUNCTION public.is_partner_account_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_partner_account_user() TO authenticated;

DROP POLICY IF EXISTS reservations_chauffeur_read ON public.reservations;
CREATE POLICY reservations_chauffeur_read ON public.reservations
  FOR SELECT TO authenticated
  USING (
    NOT (SELECT public.is_partner_account_user())
    AND EXISTS (
      SELECT 1
      FROM public.chauffeur_missions m
      JOIN public.chauffeurs c ON c.id = m.chauffeur_id
      WHERE m.reservation_id = reservations.id
        AND c.auth_user_id = (SELECT auth.uid())
        AND m.status IN ('assigned', 'accepted', 'in_progress', 'completed')
    )
  );

-- Remove only legacy broad document policies if they exist. The current scoped
-- contract_documents_all_scoped policy is intentionally retained; its access
-- is now constrained by partner_can_manage_reservation above.
DROP POLICY IF EXISTS contract_documents_all ON public.contract_documents;
DROP POLICY IF EXISTS contract_documents_authenticated_read ON public.contract_documents;
DROP POLICY IF EXISTS contract_documents_partner_access ON public.contract_documents;
DROP POLICY IF EXISTS contract_documents_partner_manage ON public.contract_documents;
DO $cleanup_legacy_document_policies$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'contract_documents'
      AND policyname <> 'contract_documents_all_scoped'
      AND (
        roles && ARRAY['anon'::name, 'public'::name]
        OR regexp_replace(coalesce(qual, ''), '[[:space:]()]', '', 'g') = 'true'
        OR regexp_replace(coalesce(with_check, ''), '[[:space:]()]', '', 'g') = 'true'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.contract_documents', v_policy.policyname);
  END LOOP;
END;
$cleanup_legacy_document_policies$;

-- Safe-view reads are masked. Preserve phone values unconditionally in this
-- partner-scoped write RPC, even if a modified client includes phone keys.
CREATE OR REPLACE FUNCTION public.partner_update_reservation(
  p_reservation_id uuid,
  p_payload jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_old public.reservations%rowtype;
  v_start timestamptz := nullif(p_payload->>'start_at','')::timestamptz;
  v_end timestamptz := nullif(p_payload->>'end_at','')::timestamptz;
  v_status public.reservation_status;
  v_paid numeric := 0;
  v_total numeric;
  v_days integer;
  v_rate12 numeric;
  v_rate24 numeric;
  v_rental numeric;
  v_delivery numeric;
  v_recovery numeric;
  v_chauffeur numeric;
  v_with_driver boolean;
  v_delivery_requested boolean;
  v_recovery_requested boolean;
  v_distance_band text;
  v_pricing_changed boolean;
BEGIN
  IF NOT public.partner_can_manage_reservation(p_reservation_id) THEN
    RAISE EXCEPTION 'Réservation non accessible avec ce compte.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_old FROM public.reservations WHERE id=p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Réservation introuvable.' USING ERRCODE='P0002'; END IF;
  v_with_driver := coalesce(nullif(p_payload->>'with_driver','')::boolean,v_old.with_driver);
  v_delivery_requested := CASE WHEN p_payload ? 'delivery_requested' THEN coalesce((p_payload->>'delivery_requested')::boolean,false) ELSE coalesce(v_old.delivery_fee,0)>0 END;
  v_recovery_requested := CASE WHEN p_payload ? 'recovery_requested' THEN coalesce((p_payload->>'recovery_requested')::boolean,false) ELSE coalesce(v_old.recovery_fee,0)>0 END;
  v_distance_band := coalesce(nullif(p_payload->>'distance_band',''),v_old.distance_band,'0_30');
  IF v_start IS NULL OR v_end IS NULL OR v_end <= v_start THEN
    RAISE EXCEPTION 'Période de réservation invalide.' USING ERRCODE='22023';
  END IF;
  v_status := coalesce(nullif(p_payload->>'status','')::public.reservation_status,v_old.status);
  IF v_status NOT IN ('pre_reserved','reserved','cancelled','completed')
     OR NOT ((v_status=v_old.status) OR (v_old.status='pre_reserved' AND v_status IN ('reserved','cancelled'))
       OR (v_old.status='reserved' AND v_status IN ('cancelled','completed'))) THEN
    RAISE EXCEPTION 'Transition de statut non autorisée.' USING ERRCODE='22023';
  END IF;
  IF nullif(p_payload->>'vehicle_id','')::uuid IS DISTINCT FROM v_old.vehicle_id THEN
    RAISE EXCEPTION 'Le véhicule ne peut pas être changé depuis cet écran.' USING ERRCODE='22023';
  END IF;
  IF NOT public.reservation_vehicle_contract_covers(v_old.vehicle_id,v_end) THEN
    RAISE EXCEPTION 'Le contrat du véhicule ne couvre pas cette période.' USING ERRCODE='22023';
  END IF;
  SELECT greatest(coalesce(v_old.deposit_amount,0),coalesce(sum(p.amount),0)) INTO v_paid
    FROM public.payments p WHERE p.reservation_id=p_reservation_id;
  v_pricing_changed := v_start IS DISTINCT FROM v_old.start_at OR v_end IS DISTINCT FROM v_old.end_at
    OR v_with_driver IS DISTINCT FROM v_old.with_driver
    OR v_delivery_requested IS DISTINCT FROM (coalesce(v_old.delivery_fee,0)>0)
    OR v_recovery_requested IS DISTINCT FROM (coalesce(v_old.recovery_fee,0)>0)
    OR v_distance_band IS DISTINCT FROM coalesce(v_old.distance_band,'0_30');
  IF v_pricing_changed AND v_status IN ('pre_reserved','reserved') AND EXISTS (
    SELECT 1 FROM public.maintenance m WHERE m.vehicle_id=v_old.vehicle_id AND m.start_at<v_end AND m.end_at>v_start
  ) THEN RAISE EXCEPTION 'Le véhicule est en maintenance sur cette période.' USING ERRCODE='23P01'; END IF;
  IF NOT v_pricing_changed THEN
    v_total := v_old.total_amount;
    v_days := v_old.days;
    v_rate12 := v_old.rate_12h;
    v_rate24 := v_old.rate_24h;
    v_rental := greatest(0,coalesce(v_old.total_amount,0)-coalesce(v_old.delivery_fee,0)-coalesce(v_old.recovery_fee,0)-coalesce(v_old.chauffeur_fee,0));
    v_delivery := coalesce(v_old.delivery_fee,0);
    v_recovery := coalesce(v_old.recovery_fee,0);
    v_chauffeur := coalesce(v_old.chauffeur_fee,0);
  ELSE
    SELECT q.billed_days,q.rate_12h,q.rate_24h,q.rental_amount,q.delivery_fee,q.recovery_fee,q.chauffeur_fee,q.total_amount
      INTO v_days,v_rate12,v_rate24,v_rental,v_delivery,v_recovery,v_chauffeur,v_total
      FROM public.partner_calculate_reservation_quote(
        v_old.vehicle_id,v_start,v_end,v_with_driver,v_delivery_requested,
        v_recovery_requested,v_distance_band) q;
    v_total := greatest(0,v_total-least(v_total,coalesce(v_old.promo_discount,0)));
  END IF;
  IF v_paid > v_total THEN RAISE EXCEPTION 'La nouvelle période ferait passer le total sous les montants déjà enregistrés.' USING ERRCODE='22023'; END IF;
  UPDATE public.reservations SET
    customer_name=nullif(btrim(p_payload->>'customer_name'),''),
    customer_phone=v_old.customer_phone,
    whatsapp_phone=v_old.whatsapp_phone,
    customer_email=CASE WHEN p_payload ? 'customer_email' THEN nullif(btrim(p_payload->>'customer_email'),'') ELSE v_old.customer_email END,
    customer_address=CASE WHEN p_payload ? 'customer_address' THEN nullif(btrim(p_payload->>'customer_address'),'') ELSE v_old.customer_address END,
    customer_license=CASE WHEN p_payload ? 'customer_license' THEN nullif(btrim(p_payload->>'customer_license'),'') ELSE v_old.customer_license END,
    customer_cin=CASE WHEN p_payload ? 'customer_cin' THEN nullif(btrim(p_payload->>'customer_cin'),'') ELSE v_old.customer_cin END,
    start_at=v_start,end_at=v_end,days=v_days,daily_rate=v_old.daily_rate,rate_12h=v_rate12,rate_24h=v_rate24,
    with_driver=v_with_driver,distance_band=v_distance_band,delivery_fee=v_delivery,recovery_fee=v_recovery,chauffeur_fee=v_chauffeur,
    extra_fees=v_delivery+v_recovery+v_chauffeur,total_amount=v_total,deposit_amount=v_paid,
    payment_status=CASE WHEN v_paid<=0 THEN 'pending'::public.payment_status
      WHEN v_paid>=v_total AND v_total>0 THEN 'paid'::public.payment_status ELSE 'partial'::public.payment_status END,
    trip_from=nullif(btrim(p_payload->>'trip_from'),''),trip_to=nullif(btrim(p_payload->>'trip_to'),''),
    notes=nullif(btrim(p_payload->>'notes'),''),status=v_status,updated_at=now()
  WHERE id=p_reservation_id;
  RETURN p_reservation_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.partner_update_reservation(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_update_reservation(uuid,jsonb) TO authenticated;

-- Retain invoice release and server-side OTP generation, but return neither
-- phone number nor OTP to the partner browser.
CREATE OR REPLACE FUNCTION public.partner_release_invoice_and_create_otp(p_reservation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_ref text;
  v_phone text;
  v_deposit numeric;
  v_total numeric;
  v_otp text;
  v_status public.reservation_status;
BEGIN
  IF NOT public.partner_can_manage_reservation(p_reservation_id) THEN
    RAISE EXCEPTION 'Réservation non accessible avec ce compte.' USING ERRCODE='42501';
  END IF;
  SELECT reference,customer_phone,deposit_amount,total_amount,status
    INTO v_ref,v_phone,v_deposit,v_total,v_status
    FROM public.reservations WHERE id=p_reservation_id FOR UPDATE;
  IF v_ref IS NULL OR v_status NOT IN ('reserved','completed') OR coalesce(v_deposit,0)<=0
     OR coalesce(v_deposit,0)>coalesce(v_total,0) OR nullif(btrim(v_phone),'') IS NULL THEN
    RAISE EXCEPTION 'Le lien client exige une réservation confirmée et un acompte enregistré.' USING ERRCODE='22023';
  END IF;
  v_otp := upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  UPDATE public.reservations SET invoice_released=true,otp_code=v_otp,updated_at=now() WHERE id=p_reservation_id;
  RETURN jsonb_build_object('reference',v_ref,'invoice_released',true);
END;
$function$;
REVOKE ALL ON FUNCTION public.partner_release_invoice_and_create_otp(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.partner_release_invoice_and_create_otp(uuid) TO authenticated;
