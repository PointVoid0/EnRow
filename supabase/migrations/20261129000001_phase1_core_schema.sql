-- EnRow Phase 1 (v3.1) Core Schema, RLS Policies & Atomic RPCs
-- Append-only migration: never edit after merge.

-- ============================================================================
-- 1. ENUMS
-- ============================================================================

CREATE TYPE public.event_status AS ENUM (
  'DRAFT',
  'PUBLISHED',
  'REGISTRATION_CLOSED',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE public.event_visibility AS ENUM (
  'PUBLIC',
  'UNLISTED',
  'GROUP_ONLY'
);

CREATE TYPE public.ticket_status AS ENUM (
  'PENDING_PAYMENT',
  'PENDING_VERIFICATION',
  'PENDING_APPROVAL',
  'ISSUED',
  'CHECKED_IN',
  'EXPIRED',
  'REJECTED',
  'REVOKED'
);

CREATE TYPE public.payment_method AS ENUM (
  'FREE',
  'EWALLET',
  'CASH_ONSITE'
);

CREATE TYPE public.email_delivery_status AS ENUM (
  'PENDING',
  'SENT',
  'FAILED'
);

CREATE TYPE public.ticket_audit_action AS ENUM (
  'APPROVED',
  'REJECTED',
  'CHECKED_IN',
  'MANUAL_CHECKIN',
  'UNDO_CHECKIN',
  'REVOKED',
  'EMAIL_RESENT',
  'RECOVERY_REQUESTED'
);

-- ============================================================================
-- 2. TABLES & INDEXES
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    AND char_length(slug) BETWEEN 3 AND 80
  ),
  host_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  group_id uuid NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 140),
  description text NOT NULL DEFAULT '',
  status public.event_status NOT NULL DEFAULT 'DRAFT',
  visibility public.event_visibility NOT NULL DEFAULT 'PUBLIC',
  requires_approval boolean NOT NULL DEFAULT false,
  max_capacity integer NULL CHECK (max_capacity IS NULL OR max_capacity > 0),
  seat_hold_minutes integer NOT NULL DEFAULT 20 CHECK (seat_hold_minutes BETWEEN 15 AND 30),
  venue_name text NOT NULL CHECK (char_length(btrim(venue_name)) >= 2),
  venue_address text NOT NULL DEFAULT '',
  venue_lat double precision NULL CHECK (venue_lat IS NULL OR venue_lat BETWEEN -90 AND 90),
  venue_lng double precision NULL CHECK (venue_lng IS NULL OR venue_lng BETWEEN -180 AND 180),
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_ends_after_starts CHECK (ends_at > starts_at),
  CONSTRAINT events_coordinates_paired CHECK ((venue_lat IS NULL) = (venue_lng IS NULL))
);

CREATE INDEX idx_events_host_id ON public.events (host_id);
CREATE INDEX idx_events_status_starts_at ON public.events (status, starts_at);

CREATE TABLE public.ticket_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '',
  price_centavos integer NOT NULL DEFAULT 0 CHECK (price_centavos >= 0),
  max_capacity integer NULL CHECK (max_capacity IS NULL OR max_capacity > 0),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ticket_tiers_event_id ON public.ticket_tiers (event_id, sort_order);

CREATE TABLE public.tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code text NOT NULL UNIQUE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  tier_id uuid NOT NULL REFERENCES public.ticket_tiers(id) ON DELETE RESTRICT,
  user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  attendee_name text NOT NULL CHECK (char_length(btrim(attendee_name)) BETWEEN 2 AND 120),
  attendee_email text NOT NULL,
  attendee_email_normalized text NOT NULL GENERATED ALWAYS AS (lower(btrim(attendee_email))) STORED,
  attendee_org text NOT NULL DEFAULT '',
  attendee_phone text NOT NULL CHECK (char_length(btrim(attendee_phone)) BETWEEN 7 AND 30),
  ra10173_consent_at timestamptz NOT NULL,
  status public.ticket_status NOT NULL,
  payment_method public.payment_method NOT NULL DEFAULT 'FREE',
  payment_ref_normalized text NULL,
  payment_proof_path text NULL,
  hold_expires_at timestamptz NULL,
  qr_version smallint NULL CHECK (qr_version IS NULL OR qr_version > 0),
  email_status public.email_delivery_status NOT NULL DEFAULT 'PENDING',
  email_error text NULL,
  email_sent_at timestamptz NULL,
  approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  checked_in_at timestamptz NULL,
  checked_in_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  checked_in_by_label text NULL,
  rejection_reason text NULL,
  revocation_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tickets_qr_mint_gate CHECK (
    qr_version IS NULL OR status IN ('ISSUED', 'CHECKED_IN', 'REVOKED')
  )
);

CREATE UNIQUE INDEX uniq_tickets_active_email_per_event
  ON public.tickets (event_id, attendee_email_normalized)
  WHERE status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED');

CREATE UNIQUE INDEX uniq_tickets_payment_ref_per_event
  ON public.tickets (event_id, payment_ref_normalized)
  WHERE payment_ref_normalized IS NOT NULL
    AND status NOT IN ('EXPIRED', 'REJECTED');

CREATE INDEX idx_tickets_event_status ON public.tickets (event_id, status);
CREATE INDEX idx_tickets_tier_active
  ON public.tickets (tier_id)
  WHERE status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED');
CREATE INDEX idx_tickets_hold_expires
  ON public.tickets (hold_expires_at)
  WHERE status = 'PENDING_PAYMENT';
CREATE INDEX idx_tickets_user_id
  ON public.tickets (user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE public.gate_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 2 AND 80),
  pass_token_hash text NOT NULL UNIQUE,
  pin_hash text NOT NULL,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gate_passes_valid_window CHECK (valid_until > valid_from)
);

CREATE INDEX idx_gate_passes_event_id ON public.gate_passes (event_id);

CREATE TABLE public.event_scanners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_scanners_unique_member UNIQUE (event_id, user_id)
);

CREATE INDEX idx_event_scanners_user_active
  ON public.event_scanners (user_id, event_id)
  WHERE revoked_at IS NULL;

CREATE TABLE public.ticket_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  action public.ticket_audit_action NOT NULL,
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_label text NOT NULL,
  reason text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ticket_audit_logs_ticket_id ON public.ticket_audit_logs (ticket_id, created_at DESC);
CREATE INDEX idx_ticket_audit_logs_event_id ON public.ticket_audit_logs (event_id, created_at DESC);

CREATE TABLE public.ticket_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose IN ('CONFIRMATION', 'RECOVERY')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ticket_recovery_ticket_created
  ON public.ticket_recovery_tokens (ticket_id, created_at DESC);

-- ============================================================================
-- 3. AUTH USER -> PROFILE TRIGGER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name text;
BEGIN
  v_full_name := coalesce(
    nullif(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(NEW.email, 'Organizer'), '@', 1)
  );
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'Event Organizer';
  END IF;

  INSERT INTO public.profiles (id, full_name, email)
  VALUES (NEW.id, left(v_full_name, 120), coalesce(NEW.email, ''))
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 4. ROW LEVEL SECURITY (DEFAULT DENY)
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_scanners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_recovery_tokens ENABLE ROW LEVEL SECURITY;

-- profiles
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT TO authenticated
  USING (id = (select auth.uid()));

CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- events
CREATE POLICY events_public_read
  ON public.events FOR SELECT TO anon, authenticated
  USING (
    status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
    AND visibility IN ('PUBLIC', 'UNLISTED')
  );

CREATE POLICY events_host_select
  ON public.events FOR SELECT TO authenticated
  USING (host_id = (select auth.uid()));

CREATE POLICY events_host_insert
  ON public.events FOR INSERT TO authenticated
  WITH CHECK (host_id = (select auth.uid()));

CREATE POLICY events_host_update
  ON public.events FOR UPDATE TO authenticated
  USING (host_id = (select auth.uid()))
  WITH CHECK (host_id = (select auth.uid()));

CREATE POLICY events_host_delete
  ON public.events FOR DELETE TO authenticated
  USING (host_id = (select auth.uid()));

-- ticket_tiers
CREATE POLICY ticket_tiers_public_read
  ON public.ticket_tiers FOR SELECT TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = ticket_tiers.event_id
        AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
        AND e.visibility IN ('PUBLIC', 'UNLISTED')
    )
  );

CREATE POLICY ticket_tiers_host_all
  ON public.ticket_tiers FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = ticket_tiers.event_id
        AND e.host_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = ticket_tiers.event_id
        AND e.host_id = (select auth.uid())
    )
  );

-- tickets (event_scanners intentionally denied direct SELECT for RA 10173 PII minimization)
CREATE POLICY tickets_host_or_owner_select
  ON public.tickets FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = tickets.event_id
        AND e.host_id = (select auth.uid())
    )
  );

-- gate_passes
CREATE POLICY gate_passes_host_all
  ON public.gate_passes FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = gate_passes.event_id
        AND e.host_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = gate_passes.event_id
        AND e.host_id = (select auth.uid())
    )
  );

-- event_scanners
CREATE POLICY event_scanners_select_own_or_host
  ON public.event_scanners FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_scanners.event_id
        AND e.host_id = (select auth.uid())
    )
  );

CREATE POLICY event_scanners_host_write
  ON public.event_scanners FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_scanners.event_id
        AND e.host_id = (select auth.uid())
    )
  );

CREATE POLICY event_scanners_host_update
  ON public.event_scanners FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_scanners.event_id
        AND e.host_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_scanners.event_id
        AND e.host_id = (select auth.uid())
    )
  );

-- ticket_audit_logs (append-only via RPCs/server)
CREATE POLICY ticket_audit_logs_host_select
  ON public.ticket_audit_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = ticket_audit_logs.event_id
        AND e.host_id = (select auth.uid())
    )
  );

-- ============================================================================
-- 5. ATOMIC & HARDENED SECURITY DEFINER RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.expire_stale_ticket_holds(p_event_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.tickets
  SET status = 'EXPIRED',
      updated_at = now()
  WHERE public.tickets.status = 'PENDING_PAYMENT'
    AND public.tickets.hold_expires_at IS NOT NULL
    AND public.tickets.hold_expires_at <= now()
    AND (p_event_id IS NULL OR public.tickets.event_id = p_event_id);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_event_availability(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_event_active integer;
  v_tiers jsonb;
BEGIN
  SELECT * INTO v_event
  FROM public.events
  WHERE public.events.id = p_event_id
    AND public.events.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
    AND public.events.visibility IN ('PUBLIC', 'UNLISTED');

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_event_active
  FROM public.tickets
  WHERE public.tickets.event_id = p_event_id
    AND public.tickets.status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')
    AND NOT (
      public.tickets.status = 'PENDING_PAYMENT'
      AND public.tickets.hold_expires_at IS NOT NULL
      AND public.tickets.hold_expires_at <= now()
    );

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'tier_id', t.id,
      'name', t.name,
      'description', t.description,
      'price_centavos', t.price_centavos,
      'max_capacity', t.max_capacity,
      'active_count', t.active_count,
      'remaining_seats', CASE
        WHEN t.max_capacity IS NULL AND v_event.max_capacity IS NULL THEN NULL
        WHEN t.max_capacity IS NULL THEN greatest(0, v_event.max_capacity - v_event_active)
        WHEN v_event.max_capacity IS NULL THEN greatest(0, t.max_capacity - t.active_count)
        ELSE greatest(0, least(t.max_capacity - t.active_count, v_event.max_capacity - v_event_active))
      END
    )
    ORDER BY t.sort_order ASC, t.created_at ASC
  ), '[]'::jsonb)
  INTO v_tiers
  FROM (
    SELECT
      tt.id,
      tt.name,
      tt.description,
      tt.price_centavos,
      tt.max_capacity,
      tt.sort_order,
      tt.created_at,
      (
        SELECT count(*)::integer
        FROM public.tickets tk
        WHERE tk.tier_id = tt.id
          AND tk.status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')
          AND NOT (
            tk.status = 'PENDING_PAYMENT'
            AND tk.hold_expires_at IS NOT NULL
            AND tk.hold_expires_at <= now()
          )
      ) AS active_count
    FROM public.ticket_tiers tt
    WHERE tt.event_id = p_event_id
      AND tt.is_active = true
  ) t;

  RETURN jsonb_build_object(
    'event_id', v_event.id,
    'max_capacity', v_event.max_capacity,
    'active_count', v_event_active,
    'remaining_seats', CASE
      WHEN v_event.max_capacity IS NULL THEN NULL
      ELSE greatest(0, v_event.max_capacity - v_event_active)
    END,
    'is_sold_out', (v_event.max_capacity IS NOT NULL AND v_event_active >= v_event.max_capacity),
    'tiers', v_tiers
  );
END;
$$;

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

CREATE OR REPLACE FUNCTION public.checkin_ticket_atomic(
  p_event_id uuid,
  p_ticket_id uuid,
  p_actor_user_id uuid,
  p_actor_label text,
  p_method text DEFAULT 'qr_scan'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_status public.event_status;
  v_updated public.tickets%ROWTYPE;
  v_existing public.tickets%ROWTYPE;
  v_tier_name text;
BEGIN
  SELECT public.events.status INTO v_event_status
  FROM public.events
  WHERE public.events.id = p_event_id;

  IF NOT FOUND OR v_event_status NOT IN ('PUBLISHED', 'REGISTRATION_CLOSED') THEN
    RETURN jsonb_build_object(
      'state', 'RED',
      'code', 'EVENT_NOT_OPEN_FOR_CHECKIN',
      'event_status', v_event_status
    );
  END IF;

  UPDATE public.tickets
  SET status = 'CHECKED_IN',
      checked_in_at = now(),
      checked_in_by = p_actor_user_id,
      checked_in_by_label = p_actor_label,
      updated_at = now()
  WHERE public.tickets.id = p_ticket_id
    AND public.tickets.event_id = p_event_id
    AND public.tickets.status = 'ISSUED'
  RETURNING * INTO v_updated;

  IF FOUND THEN
    SELECT public.ticket_tiers.name INTO v_tier_name
    FROM public.ticket_tiers
    WHERE public.ticket_tiers.id = v_updated.tier_id;

    INSERT INTO public.ticket_audit_logs (
      ticket_id, event_id, action, actor_user_id, actor_label, metadata
    ) VALUES (
      v_updated.id,
      p_event_id,
      'CHECKED_IN',
      p_actor_user_id,
      p_actor_label,
      jsonb_build_object('method', coalesce(p_method, 'qr_scan'))
    );

    RETURN jsonb_build_object(
      'state', 'GREEN',
      'code', 'VALID',
      'ticket', jsonb_build_object(
        'id', v_updated.id,
        'ticket_code', v_updated.ticket_code,
        'attendee_name', v_updated.attendee_name,
        'attendee_org', v_updated.attendee_org,
        'tier_name', v_tier_name,
        'checked_in_at', v_updated.checked_in_at,
        'checked_in_by_label', v_updated.checked_in_by_label
      )
    );
  END IF;

  SELECT * INTO v_existing
  FROM public.tickets
  WHERE public.tickets.id = p_ticket_id;

  IF NOT FOUND OR v_existing.event_id <> p_event_id THEN
    RETURN jsonb_build_object(
      'state', 'RED',
      'code', 'INVALID_OR_WRONG_EVENT'
    );
  END IF;

  SELECT public.ticket_tiers.name INTO v_tier_name
  FROM public.ticket_tiers
  WHERE public.ticket_tiers.id = v_existing.tier_id;

  IF v_existing.status = 'CHECKED_IN' THEN
    RETURN jsonb_build_object(
      'state', 'YELLOW',
      'code', 'ALREADY_CHECKED_IN',
      'ticket', jsonb_build_object(
        'id', v_existing.id,
        'ticket_code', v_existing.ticket_code,
        'attendee_name', v_existing.attendee_name,
        'attendee_org', v_existing.attendee_org,
        'tier_name', v_tier_name,
        'checked_in_at', v_existing.checked_in_at,
        'checked_in_by_label', v_existing.checked_in_by_label
      )
    );
  END IF;

  IF v_existing.status = 'REVOKED' THEN
    RETURN jsonb_build_object(
      'state', 'RED',
      'code', 'REVOKED'
    );
  END IF;

  RETURN jsonb_build_object(
    'state', 'RED',
    'code', 'NOT_ISSUED',
    'status', v_existing.status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_manual_checkin(
  p_ticket_id uuid,
  p_actor_user_id uuid,
  p_actor_label text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ticket public.tickets%ROWTYPE;
  v_host_id uuid;
  v_event_status public.event_status;
  v_updated public.tickets%ROWTYPE;
BEGIN
  IF p_actor_user_id IS NULL OR char_length(btrim(coalesce(p_reason, ''))) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_AND_ACTOR_REQUIRED');
  END IF;

  SELECT * INTO v_ticket
  FROM public.tickets
  WHERE public.tickets.id = p_ticket_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TICKET_NOT_FOUND');
  END IF;

  SELECT e.host_id, e.status INTO v_host_id, v_event_status
  FROM public.events e
  WHERE e.id = v_ticket.event_id;

  IF v_host_id <> p_actor_user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  IF v_event_status NOT IN ('PUBLISHED', 'REGISTRATION_CLOSED') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'EVENT_NOT_OPEN_FOR_CHECKIN');
  END IF;

  UPDATE public.tickets
  SET status = 'CHECKED_IN',
      checked_in_at = now(),
      checked_in_by = p_actor_user_id,
      checked_in_by_label = p_actor_label,
      updated_at = now()
  WHERE public.tickets.id = p_ticket_id
    AND public.tickets.status = 'ISSUED'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TICKET_NOT_ISSUED');
  END IF;

  INSERT INTO public.ticket_audit_logs (
    ticket_id, event_id, action, actor_user_id, actor_label, reason
  ) VALUES (
    v_updated.id,
    v_updated.event_id,
    'MANUAL_CHECKIN',
    p_actor_user_id,
    p_actor_label,
    btrim(p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'checked_in_at', v_updated.checked_in_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_undo_checkin(
  p_ticket_id uuid,
  p_actor_user_id uuid,
  p_actor_label text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.tickets%ROWTYPE;
  v_host_id uuid;
  v_updated public.tickets%ROWTYPE;
BEGIN
  IF p_actor_user_id IS NULL OR char_length(btrim(coalesce(p_reason, ''))) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_AND_ACTOR_REQUIRED');
  END IF;

  SELECT * INTO v_existing
  FROM public.tickets
  WHERE public.tickets.id = p_ticket_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TICKET_NOT_FOUND');
  END IF;

  SELECT public.events.host_id INTO v_host_id
  FROM public.events
  WHERE public.events.id = v_existing.event_id;

  IF v_host_id <> p_actor_user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  UPDATE public.tickets
  SET status = 'ISSUED',
      checked_in_at = NULL,
      checked_in_by = NULL,
      checked_in_by_label = NULL,
      updated_at = now()
  WHERE public.tickets.id = p_ticket_id
    AND public.tickets.status = 'CHECKED_IN'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TICKET_NOT_CHECKED_IN');
  END IF;

  INSERT INTO public.ticket_audit_logs (
    ticket_id, event_id, action, actor_user_id, actor_label, reason, metadata
  ) VALUES (
    v_updated.id,
    v_updated.event_id,
    'UNDO_CHECKIN',
    p_actor_user_id,
    p_actor_label,
    btrim(p_reason),
    jsonb_build_object(
      'previous_checked_in_at', v_existing.checked_in_at,
      'previous_checked_in_by_label', v_existing.checked_in_by_label
    )
  );

  RETURN jsonb_build_object('ok', true, 'status', v_updated.status);
END;
$$;

-- Restrict RPC execute grants strictly
REVOKE ALL ON FUNCTION public.expire_stale_ticket_holds(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_stale_ticket_holds(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.get_event_availability(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_event_availability(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_ticket_seat(uuid, uuid, text, text, text, text, text, timestamptz, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.checkin_ticket_atomic(uuid, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.checkin_ticket_atomic(uuid, uuid, uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_manual_checkin(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_manual_checkin(uuid, uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_undo_checkin(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_undo_checkin(uuid, uuid, text, text) TO service_role;

-- Schedule hold expiration every minute when pg_cron is installed
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'enrow_expire_ticket_holds',
      '* * * * *',
      $cron$SELECT public.expire_stale_ticket_holds();$cron$
    );
  END IF;
END;
$$;
