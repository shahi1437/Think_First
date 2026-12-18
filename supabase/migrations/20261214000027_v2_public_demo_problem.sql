BEGIN;

-- Phase 8 V2 Public Demo Problem ("Try one problem without an account") — additive only
-- Dedicated public demo table: sample tests ONLY, zero hidden tests, never linked to private curriculum.

CREATE TABLE IF NOT EXISTS public.public_demo_problems (
    slug text PRIMARY KEY,
    title_en text NOT NULL,
    title_bn text NOT NULL,
    prompt_en text NOT NULL,
    prompt_bn text NOT NULL,
    language_slug text NOT NULL DEFAULT 'python',
    starter_code text NOT NULL,
    sample_tests_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.public_demo_problems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_demo_problems FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.public_demo_problems FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_demo_problems TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_demo_problems TO service_role;

DROP POLICY IF EXISTS public_demo_problems_read_active ON public.public_demo_problems;
CREATE POLICY public_demo_problems_read_active ON public.public_demo_problems
    FOR SELECT TO anon, authenticated
    USING (is_active = true);

INSERT INTO public.public_demo_problems (
    slug,
    title_en,
    title_bn,
    prompt_en,
    prompt_bn,
    language_slug,
    starter_code,
    sample_tests_json,
    is_active
)
VALUES (
    'demo-fix-inclusive-sum',
    'Fix the Loop: Sum from 1 to N',
    'লুপের ভুল ঠিক করুন: ১ থেকে N পর্যন্ত যোগফল',
    'This Python program reads an integer N and should print the sum 1 + 2 + ... + N. Spot the off-by-one bug in range() and fix it!',
    'এই পাইথন প্রোগ্রামটি একটি পূর্ণসংখ্যা N পড়ে ১ + ২ + ... + N এর যোগফল প্রিন্ট করবে। range()-এর বাউন্ডারি ভুলটি খুঁজে ঠিক করুন!',
    'python',
    E'n = int(input().strip())\ntotal = 0\nfor i in range(1, n):\n    total += i\nprint(total)\n',
    '[
      {"name": "Sample 1 (N=5)", "input_data": "5\n", "expected_output": "15"},
      {"name": "Sample 2 (N=1)", "input_data": "1\n", "expected_output": "1"}
    ]'::jsonb,
    true
)
ON CONFLICT (slug) DO NOTHING;

COMMIT;
