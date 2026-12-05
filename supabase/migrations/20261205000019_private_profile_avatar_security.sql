BEGIN;

REVOKE UPDATE ON public.profiles FROM authenticated;
REVOKE UPDATE (avatar_url) ON public.profiles FROM authenticated;
GRANT UPDATE (full_name) ON public.profiles TO authenticated;

DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
        RAISE NOTICE 'Supabase Storage schema is unavailable; profile avatar bucket provisioning skipped.';
        RETURN;
    END IF;

    EXECUTE 'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY';

    INSERT INTO storage.buckets (
        id,
        name,
        public,
        file_size_limit,
        allowed_mime_types
    )
    VALUES (
        'profile-avatars',
        'profile-avatars',
        FALSE,
        2097152,
        ARRAY['image/webp']::text[]
    )
    ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        public = FALSE,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

    EXECUTE 'DROP POLICY IF EXISTS profile_avatars_private_deny_clients ON storage.objects';
    EXECUTE $policy$
        CREATE POLICY profile_avatars_private_deny_clients
        ON storage.objects
        AS RESTRICTIVE
        FOR ALL
        TO anon, authenticated
        USING (bucket_id <> 'profile-avatars')
        WITH CHECK (bucket_id <> 'profile-avatars')
    $policy$;
END
$$;

COMMIT;
