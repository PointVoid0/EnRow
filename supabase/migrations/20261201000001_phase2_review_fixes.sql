-- EnRow Phase 2 Review Fixes (Append-Only Migration)
-- Prevents direct PostgREST client updates from spoofing profiles.email or setting
-- arbitrary external tracking URLs on profiles.avatar_url (bypassing /api/profile url-guard).

CREATE OR REPLACE FUNCTION public.guard_profile_client_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Direct email modification is not permitted'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url AND NEW.avatar_url IS NOT NULL THEN
      IF NEW.avatar_url ~ '(\.\.|\\)'
         OR NEW.avatar_url !~ ('^https?://[^/?#]+/storage/v1/object/public/public-media/avatars/' || OLD.id::text || '/[A-Za-z0-9._-]+$') THEN
        RAISE EXCEPTION 'Avatar URL must reference an avatar uploaded by your account'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_profile_client_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_client_update();
