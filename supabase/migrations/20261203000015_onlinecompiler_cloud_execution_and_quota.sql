-- =============================================================================
-- Migration 0015: OnlineCompiler.io Cloud Execution Provider & Monthly Quota
-- =============================================================================
-- 1. Allows 'onlinecompiler' alongside 'judge0' and 'piston' in
--    submissions.execution_provider and execution_results.execution_provider.
-- 2. Adds RLS-hardened public.cloud_execution_monthly_usage for durable
--    monthly quota enforcement and Admin operational telemetry across restarts.
-- =============================================================================

ALTER TABLE public.submissions
    DROP CONSTRAINT IF EXISTS submissions_execution_provider_check;

ALTER TABLE public.submissions
    ADD CONSTRAINT submissions_execution_provider_check
    CHECK (execution_provider IN ('onlinecompiler', 'judge0', 'piston')) NOT VALID;

ALTER TABLE public.execution_results
    DROP CONSTRAINT IF EXISTS execution_results_execution_provider_check;

ALTER TABLE public.execution_results
    ADD CONSTRAINT execution_results_execution_provider_check
    CHECK (execution_provider IN ('onlinecompiler', 'judge0', 'piston')) NOT VALID;

CREATE TABLE IF NOT EXISTS public.cloud_execution_monthly_usage (
    year_month text NOT NULL CHECK (year_month ~ '^[0-9]{4}-[0-9]{2}$'),
    provider text NOT NULL CHECK (provider IN ('onlinecompiler', 'judge0', 'piston')),
    runs_used integer NOT NULL DEFAULT 0 CHECK (runs_used >= 0),
    quota_limit integer NOT NULL DEFAULT 90000 CHECK (quota_limit > 0),
    provider_reported_submissions integer
        CHECK (provider_reported_submissions IS NULL OR provider_reported_submissions >= 0),
    provider_reported_limit integer
        CHECK (provider_reported_limit IS NULL OR provider_reported_limit > 0),
    provider_reported_remaining integer
        CHECK (provider_reported_remaining IS NULL OR provider_reported_remaining >= 0),
    provider_resets_at timestamptz,
    last_success_at timestamptz,
    last_error_at timestamptz,
    last_error_code text,
    last_error_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (year_month, provider)
);

DROP TRIGGER IF EXISTS trg_cloud_execution_monthly_usage_updated_at
    ON public.cloud_execution_monthly_usage;

CREATE TRIGGER trg_cloud_execution_monthly_usage_updated_at
    BEFORE UPDATE ON public.cloud_execution_monthly_usage
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.cloud_execution_monthly_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_execution_monthly_usage FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cloud_execution_monthly_usage_admin_select
    ON public.cloud_execution_monthly_usage;

CREATE POLICY cloud_execution_monthly_usage_admin_select
    ON public.cloud_execution_monthly_usage
    FOR SELECT
    TO authenticated
    USING (public.has_role(auth.uid(), 'admin'));

REVOKE ALL ON TABLE public.cloud_execution_monthly_usage FROM anon;
GRANT SELECT ON TABLE public.cloud_execution_monthly_usage TO authenticated;
GRANT ALL ON TABLE public.cloud_execution_monthly_usage TO service_role;
