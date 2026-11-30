-- EnRow Phase 2B: Groups, 4-Role RBAC, Consent-First Invites, Referrals & Group Events
-- Strictly append-only migration.

-- ============================================================================
-- 1. ENUMS & GROUPS TABLES (DEFAULT-DENY RLS IN SAME MIGRATION)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_role' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.group_role AS ENUM ('OWNER', 'ADMIN', 'STAFF', 'MEMBER');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_join_mode' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.group_join_mode AS ENUM ('INSTANT', 'APPROVAL_REQUIRED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'group_request_status' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.group_request_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    AND char_length(slug) BETWEEN 3 AND 80
  ),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '',
  avatar_url text NULL,
  max_members integer NULL CHECK (max_members IS NULL OR max_members > 0),
  join_mode public.group_join_mode NOT NULL DEFAULT 'APPROVAL_REQUIRED',
  join_code text NOT NULL UNIQUE CHECK (join_code ~ '^GRP-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  archived_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.group_role NOT NULL,
  invited_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_user_group
  ON public.group_members (user_id, group_id);

CREATE TABLE IF NOT EXISTS public.group_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  target_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_email_normalized text NULL,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_role public.group_role NOT NULL DEFAULT 'MEMBER',
  is_member_referral boolean NOT NULL DEFAULT false,
  admin_approved_at timestamptz NULL,
  admin_approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status public.group_request_status NOT NULL DEFAULT 'PENDING',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (target_user_id IS NOT NULL OR target_email_normalized IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_group_invites_target_user
  ON public.group_invites (target_user_id, status)
  WHERE target_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_group_invites_target_email
  ON public.group_invites (target_email_normalized, status)
  WHERE target_email_normalized IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.group_request_status NOT NULL DEFAULT 'PENDING',
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_group_join_requests_pending
  ON public.group_join_requests (group_id, user_id)
  WHERE status = 'PENDING';

-- Extend events table with banner_url, group_id FK (ON DELETE RESTRICT), and GROUP_ONLY guard
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS banner_url text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_group_id_fkey' AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_group_id_fkey
      FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_group_only_requires_group' AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_group_only_requires_group
      CHECK (visibility <> 'GROUP_ONLY' OR group_id IS NOT NULL);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_events_group_id
  ON public.events (group_id)
  WHERE group_id IS NOT NULL;

-- Enable RLS immediately on all new tables
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. RBAC HELPER FUNCTIONS (SECURITY DEFINER, PINNED SEARCH_PATH)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_group_role(
  p_group_id uuid,
  p_user_id uuid,
  p_roles public.group_role[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_group_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id = p_user_id
        AND gm.role = ANY(p_roles)
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_event(
  p_event_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_event_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = p_event_id
        AND (
          (e.group_id IS NULL AND e.host_id = p_user_id)
          OR (
            e.group_id IS NOT NULL
            AND public.has_group_role(e.group_id, p_user_id, ARRAY['OWNER', 'ADMIN']::public.group_role[])
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.has_group_role(uuid, uuid, public.group_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_group_role(uuid, uuid, public.group_role[]) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_manage_event(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_event(uuid, uuid) TO anon, authenticated, service_role;

-- ============================================================================
-- 3. RLS POLICIES (GROUPS + UPDATED PHASE 1 POLICIES FOR GROUP EVENTS)
-- ============================================================================

-- Direct SELECT on groups restricted to members so join_code stays private;
-- public pages read metadata via get_public_group() & search_public_directory().
CREATE POLICY groups_member_select
  ON public.groups FOR SELECT TO authenticated
  USING (
    public.has_group_role(
      id,
      (select auth.uid()),
      ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
    )
  );

CREATE POLICY group_members_member_select
  ON public.group_members FOR SELECT TO authenticated
  USING (
    public.has_group_role(
      group_id,
      (select auth.uid()),
      ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
    )
  );

CREATE POLICY group_invites_target_or_manager_select
  ON public.group_invites FOR SELECT TO authenticated
  USING (
    target_user_id = (select auth.uid())
    OR public.has_group_role(
      group_id,
      (select auth.uid()),
      ARRAY['OWNER', 'ADMIN']::public.group_role[]
    )
  );

CREATE POLICY group_join_requests_own_or_manager_select
  ON public.group_join_requests FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_group_role(
      group_id,
      (select auth.uid()),
      ARRAY['OWNER', 'ADMIN']::public.group_role[]
    )
  );

-- Extend events policies
DROP POLICY IF EXISTS events_host_select ON public.events;
DROP POLICY IF EXISTS events_host_insert ON public.events;
DROP POLICY IF EXISTS events_host_update ON public.events;
DROP POLICY IF EXISTS events_host_delete ON public.events;

CREATE POLICY events_group_member_select
  ON public.events FOR SELECT TO authenticated
  USING (
    visibility = 'GROUP_ONLY'
    AND status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
    AND group_id IS NOT NULL
    AND public.has_group_role(
      group_id,
      (select auth.uid()),
      ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
    )
  );

CREATE POLICY events_manager_select
  ON public.events FOR SELECT TO authenticated
  USING (public.can_manage_event(id, (select auth.uid())));

CREATE POLICY events_manager_insert
  ON public.events FOR INSERT TO authenticated
  WITH CHECK (
    host_id = (select auth.uid())
    AND (
      group_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.groups g
        WHERE g.id = events.group_id
          AND g.archived_at IS NULL
          AND public.has_group_role(g.id, (select auth.uid()), ARRAY['OWNER', 'ADMIN']::public.group_role[])
      )
    )
  );

CREATE POLICY events_manager_update
  ON public.events FOR UPDATE TO authenticated
  USING (public.can_manage_event(id, (select auth.uid())))
  WITH CHECK (
    group_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.groups g
      WHERE g.id = events.group_id
        AND g.archived_at IS NULL
        AND public.has_group_role(g.id, (select auth.uid()), ARRAY['OWNER', 'ADMIN']::public.group_role[])
    )
  );

CREATE POLICY events_manager_delete
  ON public.events FOR DELETE TO authenticated
  USING (public.can_manage_event(id, (select auth.uid())));

-- Extend ticket_tiers policies
DROP POLICY IF EXISTS ticket_tiers_host_all ON public.ticket_tiers;

CREATE POLICY ticket_tiers_group_member_read
  ON public.ticket_tiers FOR SELECT TO authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = ticket_tiers.event_id
        AND e.visibility = 'GROUP_ONLY'
        AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
        AND public.has_group_role(
          e.group_id,
          (select auth.uid()),
          ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
        )
    )
  );

CREATE POLICY ticket_tiers_manager_all
  ON public.ticket_tiers FOR ALL TO authenticated
  USING (public.can_manage_event(event_id, (select auth.uid())))
  WITH CHECK (public.can_manage_event(event_id, (select auth.uid())));

-- Extend tickets policy (STAFF and MEMBER intentionally excluded for RA 10173 PII protection)
DROP POLICY IF EXISTS tickets_host_or_owner_select ON public.tickets;

CREATE POLICY tickets_manager_or_owner_select
  ON public.tickets FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.can_manage_event(event_id, (select auth.uid()))
  );

-- Extend gate_passes, event_scanners, and ticket_audit_logs
DROP POLICY IF EXISTS gate_passes_host_all ON public.gate_passes;
CREATE POLICY gate_passes_manager_all
  ON public.gate_passes FOR ALL TO authenticated
  USING (public.can_manage_event(event_id, (select auth.uid())))
  WITH CHECK (public.can_manage_event(event_id, (select auth.uid())));

DROP POLICY IF EXISTS event_scanners_select_own_or_host ON public.event_scanners;
DROP POLICY IF EXISTS event_scanners_host_write ON public.event_scanners;
DROP POLICY IF EXISTS event_scanners_host_update ON public.event_scanners;

CREATE POLICY event_scanners_select_own_or_manager
  ON public.event_scanners FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.can_manage_event(event_id, (select auth.uid()))
  );

CREATE POLICY event_scanners_manager_write
  ON public.event_scanners FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_event(event_id, (select auth.uid())));

CREATE POLICY event_scanners_manager_update
  ON public.event_scanners FOR UPDATE TO authenticated
  USING (public.can_manage_event(event_id, (select auth.uid())))
  WITH CHECK (public.can_manage_event(event_id, (select auth.uid())));

DROP POLICY IF EXISTS ticket_audit_logs_host_select ON public.ticket_audit_logs;
CREATE POLICY ticket_audit_logs_manager_select
  ON public.ticket_audit_logs FOR SELECT TO authenticated
  USING (public.can_manage_event(event_id, (select auth.uid())));

-- ============================================================================
-- 4. ATOMIC GROUP & RBAC RPCs (SET search_path = public, pg_temp)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_group_with_owner(
  p_name text,
  p_slug text,
  p_description text,
  p_avatar_url text,
  p_max_members integer,
  p_join_mode public.group_join_mode,
  p_join_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_group public.groups%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO public.groups (
    name,
    slug,
    description,
    avatar_url,
    max_members,
    join_mode,
    join_code,
    created_by
  ) VALUES (
    btrim(p_name),
    lower(btrim(p_slug)),
    btrim(coalesce(p_description, '')),
    p_avatar_url,
    p_max_members,
    coalesce(p_join_mode, 'APPROVAL_REQUIRED'),
    upper(btrim(p_join_code)),
    v_uid
  )
  RETURNING * INTO v_group;

  INSERT INTO public.group_members (group_id, user_id, role, invited_by)
  VALUES (v_group.id, v_uid, 'OWNER', v_uid);

  RETURN jsonb_build_object(
    'ok', true,
    'group_id', v_group.id,
    'slug', v_group.slug,
    'join_code', v_group.join_code
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_group(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm text;
  v_group public.groups%ROWTYPE;
  v_member_count integer;
  v_events jsonb;
BEGIN
  v_norm := lower(btrim(coalesce(p_slug, '')));
  IF v_norm !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.slug = v_norm
    AND g.archived_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id;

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
      'ends_at', e.ends_at,
      'banner_url', e.banner_url
    ) AS row_data
    FROM public.events e
    WHERE e.group_id = v_group.id
      AND e.visibility = 'PUBLIC'
      AND e.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED')
    ORDER BY e.starts_at DESC
    LIMIT 50
  ) sub;

  RETURN jsonb_build_object(
    'id', v_group.id,
    'slug', v_group.slug,
    'name', v_group.name,
    'description', v_group.description,
    'avatar_url', v_group.avatar_url,
    'join_mode', v_group.join_mode,
    'member_count', v_member_count,
    'max_members', v_group.max_members,
    'events', v_events
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_group_by_join_code(p_join_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
  v_group public.groups%ROWTYPE;
  v_member_count integer;
BEGIN
  v_code := upper(btrim(coalesce(p_join_code, '')));
  IF v_code !~ '^GRP-[A-Z0-9]{4}-[A-Z0-9]{4}$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.join_code = v_code
    AND g.archived_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id;

  RETURN jsonb_build_object(
    'id', v_group.id,
    'slug', v_group.slug,
    'name', v_group.name,
    'description', v_group.description,
    'avatar_url', v_group.avatar_url,
    'join_mode', v_group.join_mode,
    'member_count', v_member_count,
    'max_members', v_group.max_members
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.join_group_by_code(p_join_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_group public.groups%ROWTYPE;
  v_member_count integer;
  v_existing_role public.group_role;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  v_code := upper(btrim(coalesce(p_join_code, '')));
  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.join_code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'GROUP_NOT_FOUND');
  END IF;

  IF v_group.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'GROUP_ARCHIVED');
  END IF;

  SELECT gm.role INTO v_existing_role
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id
    AND gm.user_id = v_uid;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'ALREADY_MEMBER',
      'group_id', v_group.id,
      'slug', v_group.slug,
      'name', v_group.name,
      'role', v_existing_role
    );
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id;

  IF v_group.max_members IS NOT NULL AND v_member_count >= v_group.max_members THEN
    RETURN jsonb_build_object('outcome', 'GROUP_FULL');
  END IF;

  IF v_group.join_mode = 'INSTANT' THEN
    INSERT INTO public.group_members (group_id, user_id, role, invited_by)
    VALUES (v_group.id, v_uid, 'MEMBER', NULL)
    ON CONFLICT (group_id, user_id) DO NOTHING;

    -- Mark any pending join request resolved cleanly
    UPDATE public.group_join_requests
    SET status = 'APPROVED', reviewed_at = now()
    WHERE group_id = v_group.id
      AND user_id = v_uid
      AND status = 'PENDING';

    RETURN jsonb_build_object(
      'outcome', 'JOINED',
      'group_id', v_group.id,
      'slug', v_group.slug,
      'name', v_group.name
    );
  END IF;

  INSERT INTO public.group_join_requests (group_id, user_id, status)
  VALUES (v_group.id, v_uid, 'PENDING')
  ON CONFLICT (group_id, user_id) WHERE status = 'PENDING' DO NOTHING;

  RETURN jsonb_build_object(
    'outcome', 'REQUESTED',
    'group_id', v_group.id,
    'slug', v_group.slug,
    'name', v_group.name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_group_join_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_req public.group_join_requests%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_member_count integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_req
  FROM public.group_join_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'REQUEST_NOT_FOUND');
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.id = v_req.group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'GROUP_NOT_FOUND');
  END IF;

  IF NOT public.has_group_role(v_group.id, v_uid, ARRAY['OWNER', 'ADMIN']::public.group_role[]) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  IF v_group.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'GROUP_ARCHIVED');
  END IF;

  IF v_req.status <> 'PENDING' THEN
    RETURN jsonb_build_object('outcome', 'ALREADY_RESOLVED');
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id;

  IF v_group.max_members IS NOT NULL AND v_member_count >= v_group.max_members THEN
    RETURN jsonb_build_object('outcome', 'GROUP_FULL');
  END IF;

  INSERT INTO public.group_members (group_id, user_id, role, invited_by)
  VALUES (v_group.id, v_req.user_id, 'MEMBER', v_uid)
  ON CONFLICT (group_id, user_id) DO NOTHING;

  UPDATE public.group_join_requests
  SET status = 'APPROVED',
      reviewed_by = v_uid,
      reviewed_at = now()
  WHERE id = v_req.id;

  RETURN jsonb_build_object('outcome', 'APPROVED', 'group_id', v_group.id, 'user_id', v_req.user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_group_join_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_req public.group_join_requests%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_req
  FROM public.group_join_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'REQUEST_NOT_FOUND');
  END IF;

  IF NOT public.has_group_role(v_req.group_id, v_uid, ARRAY['OWNER', 'ADMIN']::public.group_role[]) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  IF v_req.status <> 'PENDING' THEN
    RETURN jsonb_build_object('outcome', 'ALREADY_RESOLVED');
  END IF;

  UPDATE public.group_join_requests
  SET status = 'REJECTED',
      reviewed_by = v_uid,
      reviewed_at = now()
  WHERE id = v_req.id;

  RETURN jsonb_build_object('outcome', 'REJECTED');
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_group_invite(p_invite_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_confirmed timestamptz;
  v_invite public.group_invites%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_member_count integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT u.email, u.email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_uid;

  SELECT * INTO v_invite
  FROM public.group_invites gi
  WHERE gi.id = p_invite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'INVITE_NOT_FOUND');
  END IF;

  IF NOT (
    v_invite.target_user_id = v_uid
    OR (
      v_confirmed IS NOT NULL
      AND v_invite.target_email_normalized IS NOT NULL
      AND v_invite.target_email_normalized = lower(btrim(coalesce(v_email, '')))
    )
  ) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  IF v_invite.admin_approved_at IS NULL THEN
    RETURN jsonb_build_object('outcome', 'INVITE_NOT_APPROVED');
  END IF;

  IF v_invite.status <> 'PENDING' THEN
    RETURN jsonb_build_object('outcome', 'ALREADY_RESOLVED');
  END IF;

  IF v_invite.expires_at <= now() THEN
    RETURN jsonb_build_object('outcome', 'INVITE_EXPIRED');
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.id = v_invite.group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'GROUP_NOT_FOUND');
  END IF;

  IF v_group.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'GROUP_ARCHIVED');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = v_group.id AND gm.user_id = v_uid
  ) THEN
    UPDATE public.group_invites
    SET status = 'APPROVED', target_user_id = v_uid
    WHERE id = v_invite.id;

    RETURN jsonb_build_object(
      'outcome', 'ALREADY_MEMBER',
      'group_id', v_group.id,
      'slug', v_group.slug,
      'name', v_group.name
    );
  END IF;

  SELECT count(*)::integer INTO v_member_count
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id;

  IF v_group.max_members IS NOT NULL AND v_member_count >= v_group.max_members THEN
    RETURN jsonb_build_object('outcome', 'GROUP_FULL');
  END IF;

  INSERT INTO public.group_members (group_id, user_id, role, invited_by)
  VALUES (
    v_group.id,
    v_uid,
    CASE WHEN v_invite.invited_role = 'OWNER' THEN 'MEMBER'::public.group_role ELSE v_invite.invited_role END,
    v_invite.invited_by
  )
  ON CONFLICT (group_id, user_id) DO NOTHING;

  UPDATE public.group_invites
  SET status = 'APPROVED',
      target_user_id = v_uid
  WHERE id = v_invite.id;

  RETURN jsonb_build_object(
    'outcome', 'ACCEPTED',
    'group_id', v_group.id,
    'slug', v_group.slug,
    'name', v_group.name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_group_invite(p_invite_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_confirmed timestamptz;
  v_invite public.group_invites%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT u.email, u.email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_uid;

  SELECT * INTO v_invite
  FROM public.group_invites gi
  WHERE gi.id = p_invite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'INVITE_NOT_FOUND');
  END IF;

  IF NOT (
    v_invite.target_user_id = v_uid
    OR (
      v_confirmed IS NOT NULL
      AND v_invite.target_email_normalized IS NOT NULL
      AND v_invite.target_email_normalized = lower(btrim(coalesce(v_email, '')))
    )
  ) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  IF v_invite.admin_approved_at IS NULL THEN
    RETURN jsonb_build_object('outcome', 'INVITE_NOT_APPROVED');
  END IF;

  IF v_invite.status <> 'PENDING' THEN
    RETURN jsonb_build_object('outcome', 'ALREADY_RESOLVED');
  END IF;

  UPDATE public.group_invites
  SET status = 'REJECTED',
      target_user_id = v_uid
  WHERE id = v_invite.id;

  RETURN jsonb_build_object('outcome', 'DECLINED');
END;
$$;

CREATE OR REPLACE FUNCTION public.update_group_member_role(
  p_group_id uuid,
  p_target_user_id uuid,
  p_new_role public.group_role
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_actor_role public.group_role;
  v_target_role public.group_role;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  IF p_new_role = 'OWNER' THEN
    RETURN jsonb_build_object('outcome', 'USE_TRANSFER_OWNERSHIP');
  END IF;

  SELECT gm.role INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id AND gm.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND OR v_actor_role NOT IN ('OWNER', 'ADMIN') THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  SELECT gm.role INTO v_target_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id AND gm.user_id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'MEMBER_NOT_FOUND');
  END IF;

  -- Sole OWNER cannot demote themselves
  IF v_target_role = 'OWNER' THEN
    RETURN jsonb_build_object('outcome', 'SOLE_OWNER_CANNOT_LEAVE');
  END IF;

  -- ADMIN can only assign/manage STAFF and MEMBER
  IF v_actor_role = 'ADMIN' AND (v_target_role IN ('OWNER', 'ADMIN') OR p_new_role IN ('OWNER', 'ADMIN')) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  UPDATE public.group_members
  SET role = p_new_role
  WHERE group_id = p_group_id AND user_id = p_target_user_id;

  RETURN jsonb_build_object('outcome', 'UPDATED', 'role', p_new_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_group_ownership(
  p_group_id uuid,
  p_new_owner_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_actor_role public.group_role;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT gm.role INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id AND gm.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND OR v_actor_role <> 'OWNER' THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  IF p_new_owner_id = v_uid THEN
    RETURN jsonb_build_object('outcome', 'ALREADY_OWNER');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = p_group_id AND gm.user_id = p_new_owner_id
    FOR UPDATE
  ) THEN
    RETURN jsonb_build_object('outcome', 'MEMBER_NOT_FOUND');
  END IF;

  UPDATE public.group_members
  SET role = 'ADMIN'
  WHERE group_id = p_group_id AND user_id = v_uid;

  UPDATE public.group_members
  SET role = 'OWNER'
  WHERE group_id = p_group_id AND user_id = p_new_owner_id;

  RETURN jsonb_build_object('outcome', 'TRANSFERRED', 'new_owner_id', p_new_owner_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_or_remove_group_member(
  p_group_id uuid,
  p_target_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_actor_role public.group_role;
  v_target_role public.group_role;
  v_owner_count integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT gm.role INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id AND gm.user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  SELECT gm.role INTO v_target_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id AND gm.user_id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'MEMBER_NOT_FOUND');
  END IF;

  IF v_target_role = 'OWNER' THEN
    SELECT count(*)::integer INTO v_owner_count
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id AND gm.role = 'OWNER';

    IF v_owner_count <= 1 THEN
      RETURN jsonb_build_object('outcome', 'SOLE_OWNER_CANNOT_LEAVE');
    END IF;
  END IF;

  IF p_target_user_id <> v_uid THEN
    IF v_actor_role = 'OWNER' THEN
      NULL;
    ELSIF v_actor_role = 'ADMIN' AND v_target_role IN ('STAFF', 'MEMBER') THEN
      NULL;
    ELSE
      RETURN jsonb_build_object('outcome', 'FORBIDDEN');
    END IF;
  END IF;

  DELETE FROM public.group_members
  WHERE group_id = p_group_id AND user_id = p_target_user_id;

  RETURN jsonb_build_object('outcome', 'REMOVED');
END;
$$;

CREATE OR REPLACE FUNCTION public.close_or_archive_group(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_group public.groups%ROWTYPE;
  v_has_events boolean;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'GROUP_NOT_FOUND');
  END IF;

  IF NOT public.has_group_role(v_group.id, v_uid, ARRAY['OWNER']::public.group_role[]) THEN
    RETURN jsonb_build_object('outcome', 'FORBIDDEN');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.events e WHERE e.group_id = v_group.id
  ) INTO v_has_events;

  IF v_has_events THEN
    UPDATE public.groups
    SET archived_at = coalesce(archived_at, now()),
        updated_at = now()
    WHERE id = v_group.id;

    RETURN jsonb_build_object('outcome', 'OK', 'mode', 'ARCHIVED');
  END IF;

  DELETE FROM public.groups WHERE id = v_group.id;
  RETURN jsonb_build_object('outcome', 'OK', 'mode', 'DELETED');
END;
$$;

CREATE OR REPLACE FUNCTION public.link_verified_group_invites()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_confirmed_at timestamptz;
  v_updated integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT u.email, u.email_confirmed_at
  INTO v_email, v_confirmed_at
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_confirmed_at IS NULL OR v_email IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.group_invites
  SET target_user_id = v_uid
  WHERE target_user_id IS NULL
    AND status = 'PENDING'
    AND target_email_normalized = lower(btrim(v_email));

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 5. UPDATES TO EXISTING RPCs FOR GROUP EVENTS, RBAC & DISCOVERY
-- ============================================================================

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

  IF NOT public.can_manage_event(v_ticket.event_id, p_actor_user_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  SELECT e.status INTO v_event_status
  FROM public.events e
  WHERE e.id = v_ticket.event_id;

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

  IF NOT public.can_manage_event(v_existing.event_id, p_actor_user_id) THEN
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
  v_groups jsonb;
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

  IF v_profile.show_groups_joined THEN
    SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_groups
    FROM (
      SELECT jsonb_build_object(
        'id', g.id,
        'slug', g.slug,
        'name', g.name,
        'avatar_url', g.avatar_url,
        'role', gm.role
      ) AS row_data
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      WHERE gm.user_id = v_profile.id
        AND g.archived_at IS NULL
      ORDER BY g.name ASC
      LIMIT 50
    ) sub;
  ELSE
    v_groups := '[]'::jsonb;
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
    'groups', v_groups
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
  v_groups jsonb;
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

  SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_groups
  FROM (
    SELECT jsonb_build_object(
      'id', g.id,
      'slug', g.slug,
      'name', g.name,
      'description', g.description,
      'avatar_url', g.avatar_url
    ) AS row_data
    FROM public.groups g
    WHERE g.archived_at IS NULL
      AND (
        g.name ILIKE v_handle_pattern ESCAPE '\'
        OR g.slug ILIKE v_handle_pattern ESCAPE '\'
        OR g.description ILIKE v_handle_pattern ESCAPE '\'
      )
    ORDER BY g.name ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'events', v_events,
    'organizers', v_organizers,
    'groups', v_groups
  );
END;
$$;

-- ============================================================================
-- 6. STRICT RPC EXECUTE GRANTS
-- ============================================================================

REVOKE ALL ON FUNCTION public.create_group_with_owner(text, text, text, text, integer, public.group_join_mode, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_group_with_owner(text, text, text, text, integer, public.group_join_mode, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_public_group(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_group(text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.preview_group_by_join_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_group_by_join_code(text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.join_group_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_group_by_code(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_group_join_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_group_join_request(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reject_group_join_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_group_join_request(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.accept_group_invite(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_group_invite(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.decline_group_invite(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decline_group_invite(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_group_member_role(uuid, uuid, public.group_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_group_member_role(uuid, uuid, public.group_role) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.transfer_group_ownership(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_group_ownership(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.leave_or_remove_group_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leave_or_remove_group_member(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.close_or_archive_group(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.close_or_archive_group(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.link_verified_group_invites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_verified_group_invites() TO authenticated, service_role;
