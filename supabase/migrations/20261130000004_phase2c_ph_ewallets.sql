-- EnRow Phase 2C: Hardened Manual PH E-Wallets, Owner-Only Payout Channels & Receipt Verification

CREATE TYPE public.payout_provider AS ENUM (
  'GCASH',
  'MAYA',
  'MARIBANK',
  'GOTYME',
  'OTHER_EWALLET'
);

ALTER TYPE public.ticket_audit_action ADD VALUE IF NOT EXISTS 'PAYMENT_PROOF_SUBMITTED';

CREATE TABLE public.payout_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  group_id uuid NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  provider public.payout_provider NOT NULL,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 2 AND 80),
  account_name text NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 2 AND 120),
  account_number text NOT NULL CHECK (char_length(btrim(account_number)) BETWEEN 4 AND 40),
  qr_image_url text NOT NULL CHECK (char_length(btrim(qr_image_url)) BETWEEN 1 AND 500),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_payout_channel_single_scope CHECK ((owner_user_id IS NULL) <> (group_id IS NULL))
);

CREATE INDEX idx_payout_channels_owner ON public.payout_channels (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX idx_payout_channels_group ON public.payout_channels (group_id) WHERE group_id IS NOT NULL;

CREATE TABLE public.payout_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_channel_id uuid NULL REFERENCES public.payout_channels(id) ON DELETE SET NULL,
  owner_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  group_id uuid NULL REFERENCES public.groups(id) ON DELETE SET NULL,
  actor_user_id uuid NOT NULL REFERENCES public.profiles(id),
  action text NOT NULL CHECK (action IN ('CREATED', 'UPDATED', 'DEACTIVATED', 'REACTIVATED')),
  previous_snapshot jsonb NULL,
  new_snapshot jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_payout_audit_logs_owner ON public.payout_audit_logs (owner_user_id, created_at DESC) WHERE owner_user_id IS NOT NULL;
CREATE INDEX idx_payout_audit_logs_group ON public.payout_audit_logs (group_id, created_at DESC) WHERE group_id IS NOT NULL;

ALTER TABLE public.tickets
  ADD COLUMN payout_channel_id uuid NULL REFERENCES public.payout_channels(id) ON DELETE SET NULL,
  ADD COLUMN payment_proof_uploaded_at timestamptz NULL,
  ADD COLUMN payment_proof_purged_at timestamptz NULL,
  ADD COLUMN expected_amount_centavos integer NOT NULL DEFAULT 0 CHECK (expected_amount_centavos >= 0);

CREATE INDEX idx_tickets_pending_verification ON public.tickets (event_id, created_at DESC)
  WHERE status = 'PENDING_VERIFICATION';

CREATE INDEX idx_tickets_proof_retention ON public.tickets (event_id)
  WHERE payment_proof_path IS NOT NULL;

-- Strict Owner-Only RLS on payout_channels & payout_audit_logs
ALTER TABLE public.payout_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY payout_channels_select_owner_or_admin
  ON public.payout_channels
  FOR SELECT
  TO authenticated
  USING (
    (group_id IS NULL AND owner_user_id = (select auth.uid()))
    OR (
      group_id IS NOT NULL
      AND public.has_group_role(
        group_id,
        (select auth.uid()),
        ARRAY['OWNER', 'ADMIN']::public.group_role[]
      )
    )
  );

CREATE POLICY payout_channels_insert_owner_only
  ON public.payout_channels
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND (
      (group_id IS NULL AND owner_user_id = (select auth.uid()))
      OR (
        group_id IS NOT NULL
        AND owner_user_id IS NULL
        AND public.has_group_role(
          group_id,
          (select auth.uid()),
          ARRAY['OWNER']::public.group_role[]
        )
      )
    )
  );

CREATE POLICY payout_channels_update_owner_only
  ON public.payout_channels
  FOR UPDATE
  TO authenticated
  USING (
    (group_id IS NULL AND owner_user_id = (select auth.uid()))
    OR (
      group_id IS NOT NULL
      AND public.has_group_role(
        group_id,
        (select auth.uid()),
        ARRAY['OWNER']::public.group_role[]
      )
    )
  )
  WITH CHECK (
    (group_id IS NULL AND owner_user_id = (select auth.uid()))
    OR (
      group_id IS NOT NULL
      AND owner_user_id IS NULL
      AND public.has_group_role(
        group_id,
        (select auth.uid()),
        ARRAY['OWNER']::public.group_role[]
      )
    )
  );

CREATE POLICY payout_audit_logs_select_owner_only
  ON public.payout_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    (group_id IS NULL AND owner_user_id = (select auth.uid()))
    OR (
      group_id IS NOT NULL
      AND public.has_group_role(
        group_id,
        (select auth.uid()),
        ARRAY['OWNER']::public.group_role[]
      )
    )
  );

-- Update reserve_ticket_seat to snapshot expected_amount_centavos & enforce active payout channel on paid tiers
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
  v_payment_method public.payment_method;
  v_expected_amount integer;
  v_hold_expires timestamptz;
  v_qr_version smallint;
  v_ticket_id uuid;
  v_email_norm text;
BEGIN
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

  IF v_event.visibility = 'GROUP_ONLY' THEN
    IF p_user_id IS NULL OR v_event.group_id IS NULL OR NOT public.has_group_role(
      v_event.group_id,
      p_user_id,
      ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
    ) THEN
      RETURN jsonb_build_object('outcome', 'GROUP_MEMBERS_ONLY');
    END IF;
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
    v_payment_method := 'EWALLET';
    v_expected_amount := v_tier.price_centavos;
    v_hold_expires := now() + make_interval(mins => v_event.seat_hold_minutes);
    v_qr_version := NULL;
  ELSIF v_event.requires_approval THEN
    v_status := 'PENDING_APPROVAL';
    v_payment_method := 'FREE';
    v_expected_amount := 0;
    v_hold_expires := NULL;
    v_qr_version := NULL;
  ELSE
    v_status := 'ISSUED';
    v_payment_method := 'FREE';
    v_expected_amount := 0;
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
    expected_amount_centavos,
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
    v_payment_method,
    v_expected_amount,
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

REVOKE ALL ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) TO service_role;

-- Atomic Payment Proof Submission RPC
CREATE OR REPLACE FUNCTION public.submit_payment_proof(
  p_ticket_id uuid,
  p_payout_channel_id uuid,
  p_payment_ref_raw text,
  p_proof_path text,
  p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_event public.events%ROWTYPE;
  v_ref_norm text;
  v_actor_label text;
BEGIN
  SELECT * INTO v_ticket
  FROM public.tickets
  WHERE public.tickets.id = p_ticket_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'TICKET_NOT_FOUND');
  END IF;

  SELECT * INTO v_event
  FROM public.events
  WHERE public.events.id = v_ticket.event_id;

  IF NOT FOUND OR v_event.status NOT IN ('PUBLISHED', 'REGISTRATION_CLOSED') THEN
    RETURN jsonb_build_object('outcome', 'EVENT_CLOSED');
  END IF;

  PERFORM public.expire_stale_ticket_holds(v_ticket.event_id);

  SELECT * INTO v_ticket
  FROM public.tickets
  WHERE public.tickets.id = p_ticket_id
  FOR UPDATE;

  IF v_ticket.status = 'EXPIRED' THEN
    RETURN jsonb_build_object('outcome', 'HOLD_EXPIRED');
  END IF;

  IF v_ticket.status <> 'PENDING_PAYMENT' THEN
    RETURN jsonb_build_object('outcome', 'INVALID_STATUS');
  END IF;

  IF v_ticket.hold_expires_at IS NOT NULL AND v_ticket.hold_expires_at <= now() THEN
    UPDATE public.tickets
    SET status = 'EXPIRED', updated_at = now()
    WHERE public.tickets.id = p_ticket_id;

    RETURN jsonb_build_object('outcome', 'HOLD_EXPIRED');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payout_channels pc
    WHERE pc.id = p_payout_channel_id
      AND pc.is_active = true
      AND (
        (v_event.group_id IS NOT NULL AND pc.group_id = v_event.group_id)
        OR (v_event.group_id IS NULL AND pc.group_id IS NULL AND pc.owner_user_id = v_event.host_id)
      )
  ) THEN
    RETURN jsonb_build_object('outcome', 'INVALID_PAYOUT_CHANNEL');
  END IF;

  v_ref_norm := upper(regexp_replace(coalesce(p_payment_ref_raw, ''), '[^A-Za-z0-9]', '', 'g'));
  IF char_length(v_ref_norm) < 4 OR char_length(v_ref_norm) > 64 THEN
    RETURN jsonb_build_object('outcome', 'INVALID_REFERENCE');
  END IF;

  BEGIN
    UPDATE public.tickets
    SET
      status = 'PENDING_VERIFICATION',
      payout_channel_id = p_payout_channel_id,
      payment_ref_normalized = v_ref_norm,
      payment_proof_path = btrim(p_proof_path),
      payment_proof_uploaded_at = now(),
      hold_expires_at = NULL,
      updated_at = now()
    WHERE public.tickets.id = p_ticket_id
      AND public.tickets.status = 'PENDING_PAYMENT';
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('outcome', 'DUPLICATE_REFERENCE');
  END;

  v_actor_label := CASE
    WHEN p_actor_user_id IS NOT NULL THEN 'Attendee Wallet Upload'
    ELSE 'Guest Status Upload'
  END;

  INSERT INTO public.ticket_audit_logs (
    ticket_id,
    event_id,
    action,
    actor_user_id,
    actor_label,
    metadata
  ) VALUES (
    v_ticket.id,
    v_ticket.event_id,
    'PAYMENT_PROOF_SUBMITTED',
    p_actor_user_id,
    v_actor_label,
    jsonb_build_object(
      'payout_channel_id', p_payout_channel_id,
      'payment_ref_normalized', v_ref_norm
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'SUBMITTED',
    'ticket_id', v_ticket.id,
    'status', 'PENDING_VERIFICATION',
    'payment_ref_normalized', v_ref_norm
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_payment_proof(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_proof(uuid, uuid, text, text, uuid) TO service_role;
