-- Phase 2B PR 2B review fixes (append-only):
-- 1. Authorize active group members + service_role in get_event_availability for GROUP_ONLY events.
-- 2. Prevent anon / cross-user PostgREST RPC probing of has_group_role and can_manage_event.
-- 3. Allow managers of archived groups to transition remaining active events to CANCELLED or COMPLETED.

CREATE OR REPLACE FUNCTION public.has_group_role(
  p_group_id uuid,
  p_user_id uuid,
  p_roles public.group_role[]
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = p_user_id
      AND gm.role = ANY(p_roles)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_manage_event(
  p_event_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND (
        (e.group_id IS NULL AND e.host_id = p_user_id)
        OR (
          e.group_id IS NOT NULL
          AND public.has_group_role(
            e.group_id,
            p_user_id,
            ARRAY['OWNER', 'ADMIN']::public.group_role[]
          )
        )
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_group_role(uuid, uuid, public.group_role[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_group_role(uuid, uuid, public.group_role[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_manage_event(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_event(uuid, uuid) TO authenticated, service_role;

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
  v_claim_role text;
BEGIN
  v_claim_role := coalesce(auth.role(), '');

  SELECT * INTO v_event
  FROM public.events
  WHERE public.events.id = p_event_id
    AND public.events.status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED')
    AND (
      public.events.visibility IN ('PUBLIC', 'UNLISTED')
      OR (
        public.events.visibility = 'GROUP_ONLY'
        AND public.events.group_id IS NOT NULL
        AND (
          v_claim_role = 'service_role'
          OR (
            auth.uid() IS NOT NULL
            AND public.has_group_role(
              public.events.group_id,
              auth.uid(),
              ARRAY['OWNER', 'ADMIN', 'STAFF', 'MEMBER']::public.group_role[]
            )
          )
        )
      )
    );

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

DROP POLICY IF EXISTS events_manager_update ON public.events;

CREATE POLICY events_manager_update
  ON public.events FOR UPDATE TO authenticated
  USING (public.can_manage_event(id, (select auth.uid())))
  WITH CHECK (
    public.can_manage_event(id, (select auth.uid()))
    AND (
      group_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.groups g
        WHERE g.id = events.group_id
          AND (g.archived_at IS NULL OR events.status IN ('CANCELLED', 'COMPLETED'))
          AND public.has_group_role(
            g.id,
            (select auth.uid()),
            ARRAY['OWNER', 'ADMIN']::public.group_role[]
          )
      )
    )
  );
