-- =============================================================================
-- Migration 0030: Reliable keep-awake & scheduled reminders via pg_cron + pg_net
-- =============================================================================
-- Replaces unreliable GitHub Actions cron timing with Supabase Postgres pg_cron
-- + pg_net HTTP calls using secrets stored ONLY in Supabase Vault (never in git).
--
-- Required Supabase Vault secrets (Dashboard -> Integrations -> Vault -> Secrets):
--   1. backend_base_url    : e.g. https://codementor-ai-backend-6sbr.onrender.com
--   2. reminder_cron_secret: must match REMINDER_CRON_SECRET in Render
--
-- Jobs created (idempotent — unschedules prior job of same name first):
--   - think_first_keep_awake : every 10 minutes -> GET <backend_base_url>/health/live
--     (timeout 65000ms so Render cold-start finishes cleanly)
--   - think_first_reminders  : 03:00 & 13:00 UTC -> POST <backend_base_url>/api/v1/notifications/internal/send-reminders
--     with header X-Reminder-Secret from Vault (timeout 90000ms)
--
-- Safe on local/CI Postgres where pg_cron, pg_net, or vault may not be enabled.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.invoke_think_first_keep_awake()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, net, vault, pg_temp
AS $$
DECLARE
    v_base_url text;
BEGIN
    IF to_regclass('vault.decrypted_secrets') IS NULL OR to_regprocedure('net.http_get(text,jsonb,jsonb,integer)') IS NULL THEN
        RETURN;
    END IF;

    SELECT decrypted_secret INTO v_base_url
    FROM vault.decrypted_secrets
    WHERE name = 'backend_base_url'
    LIMIT 1;

    IF v_base_url IS NULL OR btrim(v_base_url) = '' THEN
        RETURN;
    END IF;

    PERFORM net.http_get(
        url := rtrim(btrim(v_base_url), '/') || '/health/live',
        headers := jsonb_build_object('User-Agent', 'think-first-pg-cron-keepawake/1.0'),
        timeout_milliseconds := 65000
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.invoke_think_first_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, net, vault, pg_temp
AS $$
DECLARE
    v_base_url text;
    v_secret text;
BEGIN
    IF to_regclass('vault.decrypted_secrets') IS NULL OR to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN
        RETURN;
    END IF;

    SELECT decrypted_secret INTO v_base_url
    FROM vault.decrypted_secrets
    WHERE name = 'backend_base_url'
    LIMIT 1;

    SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
    WHERE name = 'reminder_cron_secret'
    LIMIT 1;

    IF v_base_url IS NULL OR btrim(v_base_url) = '' OR v_secret IS NULL OR btrim(v_secret) = '' THEN
        RETURN;
    END IF;

    PERFORM net.http_post(
        url := rtrim(btrim(v_base_url), '/') || '/api/v1/notifications/internal/send-reminders',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'X-Reminder-Secret', v_secret,
            'User-Agent', 'think-first-pg-cron-reminders/1.0'
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 90000
    );
END;
$$;

-- Restrict direct invocation to postgres / service_role only (never anon or authenticated)
REVOKE ALL ON FUNCTION public.invoke_think_first_keep_awake() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.invoke_think_first_reminders() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    v_job_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        -- Unschedule prior jobs cleanly if re-applied
        SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'think_first_keep_awake' LIMIT 1;
        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;

        SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'think_first_reminders' LIMIT 1;
        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;

        -- Ping /health/live every 10 minutes to keep Render awake
        PERFORM cron.schedule(
            'think_first_keep_awake',
            '*/10 * * * *',
            'SELECT public.invoke_think_first_keep_awake();'
        );

        -- Dispatch reminders at 03:00 UTC (09:00 Asia/Dhaka) and 13:00 UTC (19:00 Asia/Dhaka)
        PERFORM cron.schedule(
            'think_first_reminders',
            '0 3,13 * * *',
            'SELECT public.invoke_think_first_reminders();'
        );
    END IF;
END;
$$;
