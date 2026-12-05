BEGIN;

CREATE TABLE public.profile_details (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    common jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(common) = 'object'),
    student jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(student) = 'object'),
    teacher jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(teacher) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_details FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_details FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profile_details TO service_role;

COMMIT;
