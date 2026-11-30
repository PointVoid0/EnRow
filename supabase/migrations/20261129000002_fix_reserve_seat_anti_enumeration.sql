-- Append-only migration: close sold-out email enumeration oracle in reserve_ticket_seat
-- Check event & tier capacity (SOLD_OUT) before checking DUPLICATE_EMAIL so
-- unregistered and registered emails behave identically when a published event is full.

CREATE OR REPLACE FUNCTION public.reserve_ticket_seat(
  p_event_id uuid,
  p_tier_id uuid,
  p_ticket_code text,
  p_attendee_name text,
  p_attendee_email text,
  p_attendee_org text,
  p_attendee_phone text,
  p_ra10173_consent_at timestamptz,
  p_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_tier public.ticket_tiers%ROWTYPE;
  v_existing public.tickets%ROWTYPE;
  v_event_active integer;
  v_tier_active integer;
  v_status public.ticket_status;
  v_hold_expires timestamptz;
  v_qr_version smallint;
  v_ticket_id uuid;
  v_email_norm text;
BEGIN
  -- Lock parent event then tier in deterministic order to avoid deadlocks
  SELECT * INTO v_event
  FROM public.events
  WHERE public.events.id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'EVENT_NOT_FOUND');
  END IF;

  SELECT * INTO v_tier
  FROM public.ticket_tiers
  WHERE public.ticket_tiers.id = p_tier_id
    AND public.ticket_tiers.event_id = p_event_id
    AND public.ticket_tiers.is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'TIER_NOT_FOUND');
  END IF;

  PERFORM public.expire_stale_ticket_holds(p_event_id);

  IF v_event.status <> 'PUBLISHED' OR now() >= v_event.ends_at THEN
    RETURN jsonb_build_object('outcome', 'REGISTRATION_CLOSED');
  END IF;

  SELECT count(*)::integer INTO v_event_active
  FROM public.tickets
  WHERE public.tickets.event_id = p_event_id
    AND public.tickets.status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED');

  IF v_event.max_capacity IS NOT NULL AND v_event_active >= v_event.max_capacity THEN
    RETURN jsonb_build_object('outcome', 'SOLD_OUT');
  END IF;

  SELECT count(*)::integer INTO v_tier_active
  FROM public.tickets
  WHERE public.tickets.tier_id = p_tier_id
    AND public.tickets.status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED');

  IF v_tier.max_capacity IS NOT NULL AND v_tier_active >= v_tier.max_capacity THEN
    RETURN jsonb_build_object('outcome', 'SOLD_OUT');
  END IF;

  v_email_norm := lower(btrim(p_attendee_email));

  SELECT * INTO v_existing
  FROM public.tickets
  WHERE public.tickets.event_id = p_event_id
    AND public.tickets.attendee_email_normalized = v_email_norm
    AND public.tickets.status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'DUPLICATE_EMAIL',
      'existing_ticket_id', v_existing.id,
      'existing_status', v_existing.status
    );
  END IF;

  IF v_tier.price_centavos > 0 THEN
    v_status := 'PENDING_PAYMENT';
    v_hold_expires := now() + make_interval(mins => v_event.seat_hold_minutes);
    v_qr_version := NULL;
  ELSIF v_event.requires_approval THEN
    v_status := 'PENDING_APPROVAL';
    v_hold_expires := NULL;
    v_qr_version := NULL;
  ELSE
    v_status := 'ISSUED';
    v_hold_expires := NULL;
    v_qr_version := 1;
  END IF;

  INSERT INTO public.tickets (
    ticket_code,
    event_id,
    tier_id,
    user_id,
    attendee_name,
    attendee_email,
    attendee_org,
    attendee_phone,
    ra10173_consent_at,
    status,
    payment_method,
    hold_expires_at,
    qr_version
  ) VALUES (
    p_ticket_code,
    p_event_id,
    p_tier_id,
    p_user_id,
    btrim(p_attendee_name),
    btrim(p_attendee_email),
    btrim(coalesce(p_attendee_org, '')),
    btrim(p_attendee_phone),
    p_ra10173_consent_at,
    v_status,
    'FREE',
    v_hold_expires,
    v_qr_version
  )
  RETURNING id INTO v_ticket_id;

  RETURN jsonb_build_object(
    'outcome', 'CREATED',
    'ticket_id', v_ticket_id,
    'ticket_code', p_ticket_code,
    'status', v_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) TO service_role;
