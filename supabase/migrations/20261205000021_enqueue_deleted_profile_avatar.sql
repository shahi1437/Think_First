BEGIN;

CREATE FUNCTION public.enqueue_deleted_profile_avatar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    -- Only queue managed private objects belonging to the deleted account.
    IF OLD.avatar_url ~ ('^' || OLD.id::text || '/[0-9a-f]{32}[.]webp$') THEN
        INSERT INTO public.profile_avatar_cleanup_queue (object_path, user_id)
        VALUES (OLD.avatar_url, OLD.id)
        ON CONFLICT (object_path) DO NOTHING;
    END IF;

    RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_deleted_profile_avatar()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_profiles_enqueue_deleted_avatar
    AFTER DELETE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.enqueue_deleted_profile_avatar();

COMMIT;
