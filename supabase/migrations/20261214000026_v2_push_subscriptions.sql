BEGIN;

-- Phase 7 V2 Free Push Notifications (Web Push VAPID + FCM v1) — additive only

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    platform text NOT NULL,
    endpoint_or_token text NOT NULL,
    keys_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    locale text NOT NULL DEFAULT 'en',
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    CONSTRAINT uq_push_subscriptions_endpoint UNIQUE (endpoint_or_token),
    CONSTRAINT ck_push_subscriptions_platform CHECK (platform IN ('web', 'fcm')),
    CONSTRAINT ck_push_subscriptions_locale CHECK (locale IN ('en', 'bn'))
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
    ON public.push_subscriptions (user_id, revoked_at)
    WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    push_enabled boolean NOT NULL DEFAULT false,
    streak_reminders boolean NOT NULL DEFAULT true,
    retention_reminders boolean NOT NULL DEFAULT true,
    assignment_reminders boolean NOT NULL DEFAULT true,
    announcement_alerts boolean NOT NULL DEFAULT true,
    quiet_hours_start integer NOT NULL DEFAULT 22,
    quiet_hours_end integer NOT NULL DEFAULT 7,
    timezone text NOT NULL DEFAULT 'Asia/Dhaka',
    daily_push_limit integer NOT NULL DEFAULT 3,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_notification_preferences_quiet_start CHECK (quiet_hours_start BETWEEN 0 AND 23),
    CONSTRAINT ck_notification_preferences_quiet_end CHECK (quiet_hours_end BETWEEN 0 AND 23),
    CONSTRAINT ck_notification_preferences_daily_limit CHECK (daily_push_limit BETWEEN 1 AND 10)
);

CREATE TABLE IF NOT EXISTS public.push_delivery_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    category text NOT NULL,
    platform text NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_delivery_log_user_sent
    ON public.push_delivery_log (user_id, sent_at DESC);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.push_delivery_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_delivery_log FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.push_subscriptions, public.notification_preferences, public.push_delivery_log
    FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;
GRANT SELECT ON public.push_delivery_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions, public.notification_preferences, public.push_delivery_log
    TO service_role;

DROP POLICY IF EXISTS push_subscriptions_own_all ON public.push_subscriptions;
CREATE POLICY push_subscriptions_own_all ON public.push_subscriptions
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notification_preferences_own_all ON public.notification_preferences;
CREATE POLICY notification_preferences_own_all ON public.notification_preferences
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS push_delivery_log_select_own ON public.push_delivery_log;
CREATE POLICY push_delivery_log_select_own ON public.push_delivery_log
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

COMMIT;
