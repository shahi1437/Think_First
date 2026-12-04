-- =============================================================================
-- Migration 0016: Validate OnlineCompiler.io Provider CHECK Constraints
-- =============================================================================
-- Runs in a separate migration transaction after Migration 0015 commits so
-- PostgreSQL validates existing rows with SHARE UPDATE EXCLUSIVE locks instead
-- of holding ACCESS EXCLUSIVE locks during table scans.
-- =============================================================================

ALTER TABLE public.submissions
    VALIDATE CONSTRAINT submissions_execution_provider_check;

ALTER TABLE public.execution_results
    VALIDATE CONSTRAINT execution_results_execution_provider_check;
