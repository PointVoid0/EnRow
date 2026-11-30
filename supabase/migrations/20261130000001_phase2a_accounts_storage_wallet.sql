-- EnRow Phase 2A (v3.1) — Accounts, 6-Digit Email OTP, Storage Buckets, Guest Linking & Public Profiles
-- Append-only migration: never edit merged Phase 1 migrations.

-- ============================================================================
-- 1. PROFILE EXTENSIONS & AUTH TRIGGER UPDATE
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN username text NULL,
  ADD COLUMN avatar_url text NULL,
  ADD COLUMN show_events_attended boolean NOT NULL DEFAULT false,
  ADD COLUMN show_groups_joined boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT profiles_username_format CHECK (
    username IS NULL OR username ~ '^[a-z0-9_]{3,30}$'
  );

CREATE UNIQUE INDEX uniq_profiles_username_lower
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name text;
  v_raw_username text;
  v_username text := NULL;
BEGIN
  v_full_name := coalesce(
    nullif(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(NEW.email, 'Organizer'), '@', 1)
  );
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'Event Organizer';
  END IF;

  v_raw_username := lower(btrim(coalesce(NEW.raw_user_meta_data ->> 'username', '')));
  IF v_raw_username ~ '^[a-z0-9_]{3,30}$' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE lower(p.username) = v_raw_username
    ) THEN
      v_username := v_raw_username;
    END IF;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, username)
  VALUES (NEW.id, left(v_full_name, 120), coalesce(NEW.email, ''), v_username)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. SUPABASE STORAGE BUCKETS & STRICT SERVER-MEDIATED POLICIES
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'public-media',
    'public-media',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'payment-proofs',
    'payment-proofs',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY enrow_public_media_read
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'public-media');

-- ============================================================================
-- 3. PHASE 2A SECURITY DEFINER RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.link_verified_guest_tickets()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_confirmed_at timestamptz;
  v_linked integer := 0;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT u.email, u.email_confirmed_at
  INTO v_email, v_confirmed_at
  FROM auth.users u
  WHERE u.id = v_uid;

  IF NOT FOUND OR v_confirmed_at IS NULL OR v_email IS NULL THEN
    RAISE EXCEPTION 'Verified email confirmation required';
  END IF;

  UPDATE public.tickets t
  SET user_id = v_uid,
      updated_at = now()
  WHERE t.user_id IS NULL
    AND t.attendee_email_normalized = lower(btrim(v_email));

  GET DIAGNOSTICS v_linked = ROW_COUNT;
  RETURN v_linked;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_profile(p_username text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm text;
  v_profile public.profiles%ROWTYPE;
  v_hosted jsonb;
  v_attended jsonb;
BEGIN
  v_norm := lower(btrim(coalesce(p_username, '')));
  IF v_norm !~ '^[a-z0-9_]{3,30}$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE lower(p.username) = v_norm
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_hosted
  FROM (
    SELECT jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'status', e.status,
      'venue_name', e.venue_name,
      'timezone', e.timezone,
      'starts_at', e.starts_at,
      'ends_at', e.ends_at
    ) AS row_data
    FROM public.events e
    WHERE e.host_id = v_profile.id
      AND e.group_id IS NULL
      AND e.visibility = 'PUBLIC'
      AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED')
    ORDER BY e.starts_at DESC
    LIMIT 50
  ) sub;

  IF v_profile.show_events_attended THEN
    SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_attended
    FROM (
      SELECT row_data
      FROM (
        SELECT DISTINCT ON (e.id)
          e.starts_at AS sort_starts_at,
          jsonb_build_object(
            'id', e.id,
            'slug', e.slug,
            'title', e.title,
            'status', e.status,
            'venue_name', e.venue_name,
            'timezone', e.timezone,
            'starts_at', e.starts_at,
            'ends_at', e.ends_at
          ) AS row_data
        FROM public.tickets t
        JOIN public.events e ON e.id = t.event_id
        WHERE t.user_id = v_profile.id
          AND t.status IN ('ISSUED', 'CHECKED_IN')
          AND e.visibility = 'PUBLIC'
          AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED')
        ORDER BY e.id, e.starts_at DESC
      ) dedup
      ORDER BY sort_starts_at DESC
      LIMIT 50
    ) sub;
  ELSE
    v_attended := '[]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'id', v_profile.id,
    'username', v_profile.username,
    'full_name', v_profile.full_name,
    'avatar_url', v_profile.avatar_url,
    'show_events_attended', v_profile.show_events_attended,
    'show_groups_joined', v_profile.show_groups_joined,
    'hosted_events', v_hosted,
    'attended_events', v_attended,
    'groups', '[]'::jsonb
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.search_public_directory(
  p_query text,
  p_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw text;
  v_handle_raw text;
  v_event_pattern text;
  v_handle_pattern text;
  v_limit integer;
  v_events jsonb;
  v_organizers jsonb;
BEGIN
  v_raw := btrim(coalesce(p_query, ''));
  v_handle_raw := btrim(regexp_replace(v_raw, '^@+', ''));

  IF char_length(v_handle_raw) < 2 THEN
    RETURN jsonb_build_object(
      'events', '[]'::jsonb,
      'organizers', '[]'::jsonb,
      'groups', '[]'::jsonb
    );
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 10), 1), 25);
  v_event_pattern := '%' || replace(replace(replace(v_raw, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_handle_pattern := '%' || replace(replace(replace(v_handle_raw, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_events
  FROM (
    SELECT jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'status', e.status,
      'venue_name', e.venue_name,
      'timezone', e.timezone,
      'starts_at', e.starts_at,
      'ends_at', e.ends_at
    ) AS row_data
    FROM public.events e
    WHERE e.visibility = 'PUBLIC'
      AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED')
      AND (
        e.title ILIKE v_event_pattern ESCAPE '\'
        OR e.venue_name ILIKE v_event_pattern ESCAPE '\'
        OR e.description ILIKE v_event_pattern ESCAPE '\'
      )
    ORDER BY e.starts_at ASC
    LIMIT v_limit
  ) sub;

  SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_organizers
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'full_name', p.full_name,
      'avatar_url', p.avatar_url
    ) AS row_data
    FROM public.profiles p
    WHERE p.username IS NOT NULL
      AND (
        p.username ILIKE v_handle_pattern ESCAPE '\'
        OR p.full_name ILIKE v_handle_pattern ESCAPE '\'
      )
    ORDER BY p.username ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'events', v_events,
    'organizers', v_organizers,
    'groups', '[]'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_verified_guest_tickets() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_verified_guest_tickets() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_public_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profile(text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.search_public_directory(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_public_directory(text, integer) TO anon, authenticated, service_role;
