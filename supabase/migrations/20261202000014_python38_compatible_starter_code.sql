-- =============================================================================
-- Migration 0014: Python 3.8.1 Compatible Seeded Starter & Reference Code
-- =============================================================================
-- Judge0 CE 1.13.1 executes Python (language ID 71) on Python 3.8.1, which
-- predates PEP 585 built-in generic subscripts (list[int], list[str], dict[...]).
-- This idempotent, data-only migration strictly scopes its updates to the exact
-- seeded problem, lesson, and diagnostic slugs defined in supabase/seed/001-003
-- without touching schema, RLS policies, user submissions, or custom problems.
-- =============================================================================

UPDATE public.problem_language_variants AS plv
SET starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(plv.starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
FROM public.problem_versions AS pv
JOIN public.problems AS p ON p.id = pv.problem_id
WHERE plv.problem_version_id = pv.id
  AND p.slug IN (
      'sum-of-even-numbers',
      'word-frequency-counter',
      'debug-max-negative-init',
      'transfer-min-temperature'
  )
  AND plv.language_slug = 'python'
  AND (plv.starter_code LIKE '%list[int]%' OR plv.starter_code LIKE '%list[str]%')
  AND plv.starter_code NOT LIKE '%from typing import%'
  AND plv.starter_code NOT LIKE '%from __future__ import annotations%';

UPDATE public.problem_language_variants AS plv
SET buggy_starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(plv.buggy_starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
FROM public.problem_versions AS pv
JOIN public.problems AS p ON p.id = pv.problem_id
WHERE plv.problem_version_id = pv.id
  AND p.slug IN (
      'sum-of-even-numbers',
      'word-frequency-counter',
      'debug-max-negative-init',
      'transfer-min-temperature'
  )
  AND plv.language_slug = 'python'
  AND plv.buggy_starter_code IS NOT NULL
  AND (plv.buggy_starter_code LIKE '%list[int]%' OR plv.buggy_starter_code LIKE '%list[str]%')
  AND plv.buggy_starter_code NOT LIKE '%from typing import%'
  AND plv.buggy_starter_code NOT LIKE '%from __future__ import annotations%';

UPDATE public.problem_reference_solutions AS prs
SET reference_solution =
    CASE
        WHEN prs.reference_solution LIKE '%dict[str, int]%' THEN
            'from typing import Dict, List' || E'\n\n' ||
            replace(
                replace(
                    replace(prs.reference_solution, 'dict[str, int]', 'Dict[str, int]'),
                    'list[int]', 'List[int]'
                ),
                'list[str]', 'List[str]'
            )
        ELSE
            'from typing import List' || E'\n\n' ||
            replace(
                replace(prs.reference_solution, 'list[int]', 'List[int]'),
                'list[str]', 'List[str]'
            )
    END
FROM public.problem_language_variants AS plv
JOIN public.problem_versions AS pv ON pv.id = plv.problem_version_id
JOIN public.problems AS p ON p.id = pv.problem_id
WHERE prs.variant_id = plv.id
  AND p.slug IN (
      'sum-of-even-numbers',
      'word-frequency-counter',
      'debug-max-negative-init',
      'transfer-min-temperature'
  )
  AND plv.language_slug = 'python'
  AND (
      prs.reference_solution LIKE '%list[int]%'
      OR prs.reference_solution LIKE '%list[str]%'
      OR prs.reference_solution LIKE '%dict[str, int]%'
  )
  AND prs.reference_solution NOT LIKE '%from typing import%'
  AND prs.reference_solution NOT LIKE '%from __future__ import annotations%';

UPDATE public.lesson_versions AS lv
SET guided_exercise = jsonb_set(
    lv.guided_exercise,
    '{starter_code}',
    to_jsonb(
        'from typing import List' || E'\n\n' ||
        replace(
            replace(lv.guided_exercise->>'starter_code', 'list[int]', 'List[int]'),
            'list[str]', 'List[str]'
        )
    )
)
FROM public.lessons AS l
WHERE lv.lesson_id = l.id
  AND l.slug IN ('functions-and-returns', 'debugging-basics')
  AND lv.guided_exercise IS NOT NULL
  AND lv.guided_exercise->>'language_slug' = 'python'
  AND (
      lv.guided_exercise->>'starter_code' LIKE '%list[int]%'
      OR lv.guided_exercise->>'starter_code' LIKE '%list[str]%'
  )
  AND lv.guided_exercise->>'starter_code' NOT LIKE '%from typing import%'
  AND lv.guided_exercise->>'starter_code' NOT LIKE '%from __future__ import annotations%';

UPDATE public.diagnostic_questions
SET starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
WHERE slug = 'diag-fn-stretch-code'
  AND language_slug = 'python'
  AND starter_code IS NOT NULL
  AND (starter_code LIKE '%list[int]%' OR starter_code LIKE '%list[str]%')
  AND starter_code NOT LIKE '%from typing import%'
  AND starter_code NOT LIKE '%from __future__ import annotations%';
