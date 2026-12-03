-- =============================================================================
-- Migration 0014: Python 3.8.1 Compatible Seeded Starter & Reference Code
-- =============================================================================
-- Judge0 CE 1.13.1 executes Python (language ID 71) on Python 3.8.1, which
-- predates PEP 585 built-in generic subscripts (list[int], list[str], dict[...]).
-- This idempotent, data-only migration upgrades seeded Python starter/reference
-- snippets that use unguarded PEP 585 annotations to Python 3.8+ typing imports
-- without touching schema, RLS policies, user submissions, or custom problems.
-- =============================================================================

UPDATE public.problem_language_variants
SET starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
WHERE language_slug = 'python'
  AND (starter_code LIKE '%list[int]%' OR starter_code LIKE '%list[str]%')
  AND starter_code NOT LIKE '%from typing import%'
  AND starter_code NOT LIKE '%from __future__ import annotations%';

UPDATE public.problem_language_variants
SET buggy_starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(buggy_starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
WHERE language_slug = 'python'
  AND buggy_starter_code IS NOT NULL
  AND (buggy_starter_code LIKE '%list[int]%' OR buggy_starter_code LIKE '%list[str]%')
  AND buggy_starter_code NOT LIKE '%from typing import%'
  AND buggy_starter_code NOT LIKE '%from __future__ import annotations%';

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
WHERE prs.variant_id = plv.id
  AND plv.language_slug = 'python'
  AND (
      prs.reference_solution LIKE '%list[int]%'
      OR prs.reference_solution LIKE '%list[str]%'
      OR prs.reference_solution LIKE '%dict[str, int]%'
  )
  AND prs.reference_solution NOT LIKE '%from typing import%'
  AND prs.reference_solution NOT LIKE '%from __future__ import annotations%';

UPDATE public.lesson_versions
SET guided_exercise = jsonb_set(
    guided_exercise,
    '{starter_code}',
    to_jsonb(
        'from typing import List' || E'\n\n' ||
        replace(
            replace(guided_exercise->>'starter_code', 'list[int]', 'List[int]'),
            'list[str]', 'List[str]'
        )
    )
)
WHERE guided_exercise IS NOT NULL
  AND guided_exercise->>'language_slug' = 'python'
  AND (
      guided_exercise->>'starter_code' LIKE '%list[int]%'
      OR guided_exercise->>'starter_code' LIKE '%list[str]%'
  )
  AND guided_exercise->>'starter_code' NOT LIKE '%from typing import%'
  AND guided_exercise->>'starter_code' NOT LIKE '%from __future__ import annotations%';

UPDATE public.diagnostic_questions
SET starter_code =
    'from typing import List' || E'\n\n' ||
    replace(
        replace(starter_code, 'list[int]', 'List[int]'),
        'list[str]', 'List[str]'
    )
WHERE language_slug = 'python'
  AND starter_code IS NOT NULL
  AND (starter_code LIKE '%list[int]%' OR starter_code LIKE '%list[str]%')
  AND starter_code NOT LIKE '%from typing import%'
  AND starter_code NOT LIKE '%from __future__ import annotations%';
