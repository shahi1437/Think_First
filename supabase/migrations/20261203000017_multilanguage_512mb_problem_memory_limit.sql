-- =============================================================================
-- Migration 0017: Immutable 512 MiB Versions for Multi-Language Cloud Grading
-- =============================================================================
-- Background:
-- - Migration 0002 defaulted problem_versions.memory_limit_kb to 131072 (128 MiB)
--   when the platform supported Python only.
-- - Multi-language curriculum problems support OpenJDK 25 (~230 MiB peak RSS on
--   OnlineCompiler.io) and Node.js 24 (~124 MiB peak RSS), and OnlineCompiler.io
--   Free strictly enforces 512 MiB (524288 KB) without enforcing lower cgroup caps.
-- - Preserves immutable version history: existing published versions (including
--   any versions pinned by assignment_problem_links.problem_version_id or
--   referenced by historical submissions) are NEVER mutated in place.
-- - Instead, draft versions are updated in place, and each of the 6 published
--   multi-language curriculum problems still at 131072 KB receives a clean new
--   published version (version_number + 1) at 524288 KB with cloned variants,
--   private reference solutions, and test cases, then advances
--   problems.current_published_version_id atomically.
-- =============================================================================

ALTER TABLE public.problem_versions
    ALTER COLUMN memory_limit_kb SET DEFAULT 524288;

-- Update unpublished drafts in place (no pinned assignments or published history).
UPDATE public.problem_versions pv
SET memory_limit_kb = 524288,
    updated_at = now()
FROM public.problems p
WHERE pv.problem_id = p.id
  AND pv.status = 'draft'
  AND pv.memory_limit_kb = 131072
  AND p.slug IN (
      'debug-max-negative-init',
      'debug-range-sum-off-by-one',
      'sum-of-even-numbers',
      'transfer-min-temperature',
      'transfer-step-range-sum',
      'word-frequency-counter'
  );

-- Create a new immutable published version (524288 KB) for each of the 6 starter
-- multi-language problems whose current published version is still at 131072 KB.
DO $$
DECLARE
    rec RECORD;
    v_next_num integer;
    v_new_version_id uuid;
    var_rec RECORD;
    v_new_variant_id uuid;
BEGIN
    FOR rec IN
        SELECT p.id AS problem_id, pv.*
        FROM public.problems p
        JOIN public.problem_versions pv ON pv.id = p.current_published_version_id
        WHERE p.slug IN (
            'debug-max-negative-init',
            'debug-range-sum-off-by-one',
            'sum-of-even-numbers',
            'transfer-min-temperature',
            'transfer-step-range-sum',
            'word-frequency-counter'
        )
          AND pv.status = 'published'
          AND pv.memory_limit_kb = 131072
    LOOP
        SELECT COALESCE(MAX(version_number), 0) + 1
        INTO v_next_num
        FROM public.problem_versions
        WHERE problem_id = rec.problem_id;

        INSERT INTO public.problem_versions (
            problem_id,
            version_number,
            title,
            statement_md,
            difficulty,
            mode,
            topics,
            skills,
            prerequisites,
            learning_objectives,
            examples,
            time_limit_ms,
            memory_limit_kb,
            track_slug,
            status,
            validated_at,
            published_at,
            created_by
        )
        VALUES (
            rec.problem_id,
            v_next_num,
            rec.title,
            rec.statement_md,
            rec.difficulty,
            rec.mode,
            rec.topics,
            rec.skills,
            rec.prerequisites,
            rec.learning_objectives,
            rec.examples,
            rec.time_limit_ms,
            524288,
            rec.track_slug,
            'published',
            COALESCE(rec.validated_at, now()),
            now(),
            rec.created_by
        )
        RETURNING id INTO v_new_version_id;

        FOR var_rec IN
            SELECT v.id AS old_variant_id,
                   v.language_slug,
                   v.starter_code,
                   v.buggy_starter_code,
                   v.debugging_prompt,
                   r.reference_solution,
                   r.expected_bug_summary,
                   r.expected_failure_category
            FROM public.problem_language_variants v
            LEFT JOIN public.problem_reference_solutions r ON r.variant_id = v.id
            WHERE v.problem_version_id = rec.id
        LOOP
            INSERT INTO public.problem_language_variants (
                problem_version_id,
                language_slug,
                starter_code,
                buggy_starter_code,
                debugging_prompt
            )
            VALUES (
                v_new_version_id,
                var_rec.language_slug,
                var_rec.starter_code,
                var_rec.buggy_starter_code,
                var_rec.debugging_prompt
            )
            RETURNING id INTO v_new_variant_id;

            IF var_rec.reference_solution IS NOT NULL THEN
                INSERT INTO public.problem_reference_solutions (
                    variant_id,
                    reference_solution,
                    expected_bug_summary,
                    expected_failure_category
                )
                VALUES (
                    v_new_variant_id,
                    var_rec.reference_solution,
                    var_rec.expected_bug_summary,
                    var_rec.expected_failure_category
                );
            END IF;
        END LOOP;

        INSERT INTO public.test_cases (
            problem_version_id,
            ordinal,
            name,
            input_data,
            expected_output,
            is_hidden,
            weight
        )
        SELECT
            v_new_version_id,
            tc.ordinal,
            tc.name,
            tc.input_data,
            tc.expected_output,
            tc.is_hidden,
            tc.weight
        FROM public.test_cases tc
        WHERE tc.problem_version_id = rec.id
        ORDER BY tc.ordinal;

        UPDATE public.problems
        SET current_published_version_id = v_new_version_id,
            updated_at = now()
        WHERE id = rec.problem_id;
    END LOOP;
END $$;
