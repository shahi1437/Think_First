-- =============================================================================
-- Migration 0017: Align Multi-Language Problem Memory Limits with 512 MiB
-- =============================================================================
-- Background:
-- - Migration 0002 defaulted problem_versions.memory_limit_kb to 131072 (128 MiB)
--   when the platform supported Python only.
-- - Multi-language curriculum problems support OpenJDK 25 (~230 MiB peak RSS on
--   OnlineCompiler.io) and Node.js 24 (~124 MiB peak RSS).
-- - OnlineCompiler.io's Judge0-compatible free sandbox strictly enforces 512 MiB
--   (524288 KB) and does not enforce lower cgroup memory limits.
-- - Updating the 6 beginner/basic multi-language curriculum problems (and the
--   column default) to 524288 KB ensures truthful 512 MiB enforcement across both
--   OnlineCompiler.io Cloud and local Judge0, while any problem explicitly set
--   below 524288 KB continues routing strictly to a capable local Judge0 worker.
-- =============================================================================

ALTER TABLE public.problem_versions
    ALTER COLUMN memory_limit_kb SET DEFAULT 524288;

UPDATE public.problem_versions pv
SET memory_limit_kb = 524288,
    updated_at = now()
FROM public.problems p
WHERE pv.problem_id = p.id
  AND p.slug IN (
      'debug-max-negative-init',
      'debug-range-sum-off-by-one',
      'sum-of-even-numbers',
      'transfer-min-temperature',
      'transfer-step-range-sum',
      'word-frequency-counter'
  )
  AND pv.memory_limit_kb = 131072;
