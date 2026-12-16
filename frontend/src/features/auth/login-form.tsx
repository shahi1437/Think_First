"use client";

import { useTx } from "@/i18n/phrases";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useRef, useState, useTransition } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { clearServiceWorkerRuntimeCache } from "@/components/pwa/pwa-provider";
import {
  ApiClientError,
  BackendUnavailableError,
  clearApiClientTokenCache,
  fetchCurrentUser,
  verifyLoginPortal,
} from "@/lib/api-client";
import { pruneOfflineStoreForAccount } from "@/lib/pwa/offline-store";
import {
  buildAuthCallbackUrl,
  clearClientAuthCaches,
} from "@/lib/auth/auth-helpers";
import {
  getPortalMismatchMessage,
  isAuthorizedForLoginPortal,
  PORTAL_LABELS,
  PORTAL_LOGIN_PATHS,
  PORTAL_PATHS,
  resolvePostLoginRedirect,
} from "@/lib/auth/roles";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { RoleName } from "@/types/identity";

const loginSchema = z.object({
  email: z.email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginFormProps {
  portal?: RoleName;
  nextPath?: string;
  initialError?: string;
  initialSuggestedPortal?: RoleName;
  onAuthenticate?: (values: LoginFormValues) => Promise<RoleName[] | void>;
}

const MAX_FAILED_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;
const INVALID_REFRESH_ERROR_CODES = new Set([
  "invalid_grant",
  "refresh_token_not_found",
]);

function isConfirmedSessionInvalidation(error: {
  status?: number;
  code?: string;
}): boolean {
  return (
    error.status === 401 ||
    (typeof error.code === "string" &&
      INVALID_REFRESH_ERROR_CODES.has(error.code.toLowerCase()))
  );
}

function pickSuggestedPortal(roles: readonly RoleName[]): RoleName | null {
  if (roles.includes("admin")) return "admin";
  if (roles.includes("teacher")) return "teacher";
  if (roles.includes("student")) return "student";
  return null;
}

export function formatAuthError(rawMessage: string, portal?: RoleName): string {
  const normalized = rawMessage.toLowerCase();
  if (
    normalized.includes("invalid login credentials") ||
    normalized.includes("invalid_credentials")
  ) {
    if (portal === "teacher" || portal === "admin") {
      const label = PORTAL_LABELS[portal];
      return `Invalid email or password for this environment. Double-check your credentials or use "Forgot password?" below. If your ${label} account has not been provisioned on this server yet, contact an administrator.`;
    }
    return 'Invalid email or password. Please double-check your credentials, or use "Forgot password?" to reset your password.';
  }
  if (normalized.includes("email not confirmed")) {
    return "Your email address is not confirmed yet. Please open the verification link sent to your inbox before signing in, or resend the confirmation email below.";
  }
  if (
    normalized.includes("rate limit") ||
    normalized.includes("too many requests") ||
    normalized.includes("429")
  ) {
    return "Too many sign-in attempts were detected. Please wait a minute before trying again.";
  }
  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("network") ||
    normalized.includes("cors")
  ) {
    return "Unable to reach the authentication service. Please check your connection and try again.";
  }
  return rawMessage;
}

const SIGN_IN_LABELS: Record<RoleName, string> = {
  student: "Sign in as Student",
  teacher: "Sign in as Teacher",
  admin: "Sign in as Admin",
};

export function LoginForm({
  portal,
  nextPath,
  initialError,
  initialSuggestedPortal,
  onAuthenticate,
}: LoginFormProps) {
  const tx = useTx();
  const router = useRouter();
  const queryClient = useContext(QueryClientContext);
  const [isNavigating, startNavigation] = useTransition();
  const [serverError, setServerError] = useState<string | null>(
    initialError ?? null,
  );
  const [suggestedPortal, setSuggestedPortal] = useState<RoleName | null>(
    initialSuggestedPortal ?? null,
  );
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resendingConfirmation, setResendingConfirmation] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [pendingVerificationToken, setPendingVerificationToken] = useState<
    string | null
  >(null);
  const [retryingVerification, setRetryingVerification] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const switchingAccountRef = useRef(false);
  const verificationGeneration = useRef(0);
  const verifyingUserId = useRef<string | undefined>(undefined);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (!configured || onAuthenticate) return;
    const { data: { subscription } } = createSupabaseBrowserClient().auth.onAuthStateChange((event, session) => {
      const currentVerifyingUserId = verifyingUserId.current;
      const sessionUserId = session?.user?.id;
      const switchedUser =
        (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") &&
        currentVerifyingUserId !== undefined &&
        sessionUserId !== currentVerifyingUserId;
      if (
        event === "SIGNED_OUT" ||
        (event === "TOKEN_REFRESHED" && !session) ||
        switchedUser
      ) {
        verificationGeneration.current += 1;
        verifyingUserId.current = undefined;
        setPendingVerificationToken(null);
        setRetryingVerification(false);
      } else if (
        event === "TOKEN_REFRESHED" &&
        session?.access_token &&
        sessionUserId === currentVerifyingUserId
      ) {
        setPendingVerificationToken(session.access_token);
      }
    });
    return () => {
      verificationGeneration.current += 1;
      subscription.unsubscribe();
    };
  }, [configured, onAuthenticate]);

  useEffect(() => {
    if (!cooldownUntil) return;
    const updateRemaining = () => {
      const remaining = Math.max(
        0,
        Math.ceil((cooldownUntil - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setCooldownUntil(null);
        setFailedAttempts(0);
      }
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  function recordFailedAttempt() {
    const nextCount = failedAttempts + 1;
    setFailedAttempts(nextCount);
    if (nextCount >= MAX_FAILED_ATTEMPTS) {
      setCooldownUntil(Date.now() + COOLDOWN_SECONDS * 1000);
    }
  }

  async function handleResendConfirmation() {
    if (!unconfirmedEmail || resendingConfirmation) return;
    setResendingConfirmation(true);
    setResendFeedback(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: unconfirmedEmail,
        options: {
          emailRedirectTo: buildAuthCallbackUrl("/student/onboarding"),
        },
      });
      if (error) {
        setResendFeedback(formatAuthError(error.message, portal));
      } else {
        setResendFeedback(
          "A new confirmation email has been requested. Please check your inbox and spam folder.",
        );
      }
    } catch {
      setResendFeedback("Could not resend the confirmation email right now.");
    } finally {
      setResendingConfirmation(false);
    }
  }

  async function finishVerifiedLogin(
    user: Awaited<ReturnType<typeof fetchCurrentUser>>,
  ) {
    if (user.roles.length === 0) {
      setPendingVerificationToken(null);
      verifyingUserId.current = undefined;
      await createSupabaseBrowserClient().auth.signOut();
      setServerError(
        "Your credentials were accepted, but no authorized role is assigned to this account yet. Please contact an administrator.",
      );
      return;
    }

    if (portal && !isAuthorizedForLoginPortal(user.roles, portal)) {
      setPendingVerificationToken(null);
      verifyingUserId.current = undefined;
      await createSupabaseBrowserClient().auth.signOut();
      recordFailedAttempt();
      setServerError(getPortalMismatchMessage(portal, user.roles));
      setSuggestedPortal(pickSuggestedPortal(user.roles));
      return;
    }

    setPendingVerificationToken(null);
    verifyingUserId.current = undefined;
    setFailedAttempts(0);
    queryClient?.clear();
    clearApiClientTokenCache();
    clearClientAuthCaches();
    clearServiceWorkerRuntimeCache();
    void pruneOfflineStoreForAccount(user.id);
    const target = portal
      ? resolvePostLoginRedirect(
          user.roles,
          nextPath ?? PORTAL_PATHS[portal],
        )
      : resolvePostLoginRedirect(user.roles, nextPath);
    router.prefetch?.(target);
    startNavigation(() => router.push(target));
  }

  async function handleVerificationFailure(
    verifyErr: unknown,
    accessToken: string,
    generation: number,
  ) {
    if (
      verifyErr instanceof ApiClientError &&
      verifyErr.status === 403 &&
      portal
    ) {
      let discoveredPortal: RoleName | null = null;
      let hasNoRoles = false;
      setPendingVerificationToken(null);
      try {
        const actualUser = await fetchCurrentUser(accessToken);
        if (actualUser.roles.length === 0) {
          hasNoRoles = true;
        } else {
          discoveredPortal = pickSuggestedPortal(actualUser.roles);
        }
      } catch {
        // Fall back cleanly to the backend denial message
      }
      if (generation !== verificationGeneration.current) return;
      verifyingUserId.current = undefined;
      await createSupabaseBrowserClient().auth.signOut();

      recordFailedAttempt();
      if (hasNoRoles) {
        setServerError(
          "Your password was accepted, but no authorized role is assigned to this account yet. Please contact an administrator.",
        );
        return;
      }
      if (discoveredPortal) {
        setSuggestedPortal(discoveredPortal);
      }
      setServerError(
        `Your password was accepted, but this account does not have ${PORTAL_LABELS[portal]} portal access. Please sign in through your authorized login portal.`,
      );
      return;
    }

    if (verifyErr instanceof BackendUnavailableError ||
        (verifyErr instanceof ApiClientError && verifyErr.status >= 500)) {
      setServerError(
        "Unable to verify your account permissions because the learning server is temporarily unreachable. Please try again in a moment.",
      );
      return;
    }

    if (verifyErr instanceof ApiClientError && verifyErr.status === 401) {
      const supabase = createSupabaseBrowserClient();
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        if (
          generation !== verificationGeneration.current ||
          switchingAccountRef.current
        ) {
          return;
        }

        if (error && !isConfirmedSessionInvalidation(error)) {
          setServerError(
            "Unable to confirm your sign-in session right now. Please retry the permission check.",
          );
          return;
        }

        if (
          session?.access_token &&
          verifyingUserId.current &&
          session.user?.id === verifyingUserId.current
        ) {
          if (session.access_token !== accessToken) {
            setPendingVerificationToken(session.access_token);
            setServerError(
              "Your sign-in session was refreshed. Please retry the permission check.",
            );
            return;
          }
        } else if (session) {
          setPendingVerificationToken(null);
          verifyingUserId.current = undefined;
          setServerError(
            "Your active account changed. Please sign in again to verify portal access.",
          );
          return;
        }

        setPendingVerificationToken(null);
        verifyingUserId.current = undefined;
        setServerError(
          "Your sign-in session could not be verified by the learning server. Please sign in again.",
        );
        await supabase.auth.signOut();
      } catch {
        if (generation === verificationGeneration.current) {
          setServerError(
            "Unable to confirm your sign-in session right now. Please retry the permission check.",
          );
        }
      }
      return;
    }

    if (verifyErr instanceof ApiClientError && verifyErr.status === 403) {
      setPendingVerificationToken(null);
      verifyingUserId.current = undefined;
      await createSupabaseBrowserClient().auth.signOut();
      recordFailedAttempt();
      setServerError(verifyErr.message);
      return;
    }

    if (!portal) {
      setPendingVerificationToken(null);
      verifyingUserId.current = undefined;
      await createSupabaseBrowserClient().auth.signOut();
    }

    setServerError(
      verifyErr instanceof Error
        ? verifyErr.message
        : "Unable to verify your account permissions right now.",
    );
  }

  async function retryPortalVerification() {
    if (!portal || !pendingVerificationToken || retryingVerification || switchingAccountRef.current) return;
    setRetryingVerification(true);
    setServerError(null);
    const generation = ++verificationGeneration.current;
    const expectedUserId = verifyingUserId.current;
    let attemptedToken: string | null = null;
    try {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();
      if (
        generation !== verificationGeneration.current ||
        switchingAccountRef.current
      ) {
        return;
      }

      if (error) {
        if (isConfirmedSessionInvalidation(error)) {
          setPendingVerificationToken(null);
          verifyingUserId.current = undefined;
          setServerError(
            "Your sign-in session has expired. Please sign in again.",
          );
          await supabase.auth.signOut();
        } else {
          setServerError(
            "Unable to refresh your sign-in session right now. Please retry the permission check.",
          );
        }
        return;
      }

      if (!session?.access_token) {
        setPendingVerificationToken(null);
        verifyingUserId.current = undefined;
        setServerError(
          "Your sign-in session has expired. Please sign in again.",
        );
        return;
      }

      if (!expectedUserId || session.user?.id !== expectedUserId) {
        setPendingVerificationToken(null);
        verifyingUserId.current = undefined;
        setServerError(
          "Your active account changed. Please sign in again to verify portal access.",
        );
        return;
      }

      attemptedToken = session.access_token;
      setPendingVerificationToken(attemptedToken);
      const user = await verifyLoginPortal(
        attemptedToken,
        portal,
        undefined,
        (token) => {
          attemptedToken = token;
          if (generation === verificationGeneration.current) {
            setPendingVerificationToken(token);
          }
        },
      );
      if (generation === verificationGeneration.current) await finishVerifiedLogin(user);
    } catch (verifyErr) {
      if (generation === verificationGeneration.current) {
        if (attemptedToken) {
          await handleVerificationFailure(verifyErr, attemptedToken, generation);
        } else {
          setServerError(
            "Unable to refresh your sign-in session right now. Please retry the permission check.",
          );
        }
      }
    } finally {
      if (generation === verificationGeneration.current) setRetryingVerification(false);
    }
  }

  async function switchLoginAccount() {
    if (switchingAccountRef.current) return;
    switchingAccountRef.current = true;
    setSwitchingAccount(true);
    verificationGeneration.current += 1;
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) {
        setServerError(formatAuthError(error.message, portal));
        return;
      }
      setPendingVerificationToken(null);
      setRetryingVerification(false);
      setServerError(null);
    } catch (error) {
      setServerError(
        error instanceof Error
          ? formatAuthError(error.message, portal)
          : "Unable to switch accounts right now.",
      );
    } finally {
      switchingAccountRef.current = false;
      setSwitchingAccount(false);
    }
  }

  async function onSubmit(values: LoginFormValues) {
    if (cooldownUntil && Date.now() < cooldownUntil) {
      setServerError(
        `Too many sign-in attempts. Please wait ${secondsLeft} seconds before trying again.`,
      );
      return;
    }

    setServerError(null);
    setSuggestedPortal(null);
    setUnconfirmedEmail(null);
    setResendFeedback(null);
    setPendingVerificationToken(null);

    try {
      if (onAuthenticate) {
        const resultRoles = await onAuthenticate(values);
        const resolvedRoles: RoleName[] =
          Array.isArray(resultRoles) && resultRoles.length > 0
            ? resultRoles
            : ["student"];
        if (portal && !isAuthorizedForLoginPortal(resolvedRoles, portal)) {
          recordFailedAttempt();
          setServerError(getPortalMismatchMessage(portal, resolvedRoles));
          setSuggestedPortal(pickSuggestedPortal(resolvedRoles));
          return;
        }
        setFailedAttempts(0);
        const target = portal
          ? resolvePostLoginRedirect(
              resolvedRoles,
              nextPath ?? PORTAL_PATHS[portal],
            )
          : resolvePostLoginRedirect(resolvedRoles, nextPath);
        router.prefetch?.(target);
        startNavigation(() => router.push(target));
        return;
      }

      const normalizedEmail = values.email.trim().toLowerCase();
      const supabase = createSupabaseBrowserClient();
      const signInResult = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: values.password,
      });
      let session = signInResult.data?.session ?? null;
      const error = signInResult.error;

      if (error) {
        recordFailedAttempt();
        if (error.message.toLowerCase().includes("email not confirmed")) {
          setUnconfirmedEmail(normalizedEmail);
        }
        setServerError(formatAuthError(error.message, portal));
        return;
      }

      if (!session?.access_token) {
        const existingSession = await supabase.auth.getSession();
        session = existingSession.data.session;
      }

      if (!session?.access_token) {
        await supabase.auth.signOut();
        setPendingVerificationToken(null);
        setServerError(
          "Your session could not be initialized. Please verify your email and try again.",
        );
        return;
      }

      verifyingUserId.current = session.user?.id;
      const generation = ++verificationGeneration.current;
      let attemptedVerificationToken = session.access_token;
      if (portal) setPendingVerificationToken(session.access_token);
      try {
        const user = portal
          ? await verifyLoginPortal(
              session.access_token,
              portal,
              undefined,
              (token) => {
                attemptedVerificationToken = token;
                if (generation === verificationGeneration.current) {
                  setPendingVerificationToken(token);
                }
              },
            )
          : await fetchCurrentUser(session.access_token);
        if (generation === verificationGeneration.current) await finishVerifiedLogin(user);
      } catch (verifyErr) {
        if (generation === verificationGeneration.current) {
          await handleVerificationFailure(
            verifyErr,
            attemptedVerificationToken,
            generation,
          );
        }
      }
    } catch (err) {
      recordFailedAttempt();
      setServerError(
        err instanceof Error
          ? formatAuthError(err.message, portal)
          : "Unable to sign in right now.",
      );
    }
  }

  const emailPlaceholder =
    portal === "admin"
      ? "admin@university.edu"
      : portal === "teacher"
        ? "instructor@university.edu"
        : "student@university.edu";

  const buttonLabel = tx(portal ? SIGN_IN_LABELS[portal] : "Sign in");

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      noValidate
      className="space-y-5"
    >
      {!configured && !onAuthenticate ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden="true"
          />
          <span>
            Authentication configuration is incomplete for this local
            environment. Please configure Supabase settings before signing in.
          </span>
        </div>
      ) : null}

      {serverError ? (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <span>{tx(serverError)}</span>
          </div>
          {suggestedPortal ? (
            <div className="pl-6">
              <Link
                href={PORTAL_LOGIN_PATHS[suggestedPortal]}
                className="text-xs font-semibold text-rose-800 underline hover:text-rose-950 dark:text-rose-300 dark:hover:text-rose-100"
              >{tx("Open")}{" "}{PORTAL_LABELS[suggestedPortal]}{" "}{tx("Login →")}</Link>
            </div>
          ) : null}
          {pendingVerificationToken && portal ? (
            <div className="flex flex-wrap gap-2 pl-6">
              <button
                type="button"
                disabled={retryingVerification || switchingAccount}
                onClick={() => {
                  void retryPortalVerification();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 transition hover:bg-rose-100/60 disabled:opacity-60 dark:border-rose-500/40 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-rose-950/60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${retryingVerification ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {retryingVerification
                  ? tx("Checking permissions...")
                  : tx("Retry permission check")}
              </button>
              <button
                type="button"
                disabled={retryingVerification || switchingAccount}
                onClick={() => {
                  void switchLoginAccount();
                }}
                className="rounded-lg px-2 py-1.5 text-xs font-semibold text-rose-800 underline hover:text-rose-950 disabled:opacity-60 dark:text-rose-300 dark:hover:text-rose-100"
              >{tx("Use a different account")}</button>
            </div>
          ) : null}
          {unconfirmedEmail ? (
            <div className="space-y-1.5 pl-6 pt-1">
              <button
                type="button"
                disabled={resendingConfirmation}
                onClick={() => {
                  void handleResendConfirmation();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 transition hover:bg-rose-100/60 disabled:opacity-60 dark:border-rose-500/40 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-rose-950/60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${resendingConfirmation ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {resendingConfirmation
                  ? tx("Sending confirmation email...")
                  : tx("Resend confirmation email")}
              </button>
              {resendFeedback ? (
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {resendFeedback}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {secondsLeft > 0 ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">{tx("Login temporarily paused for")}{" "}{secondsLeft}{tx("s due to repeated failed attempts.")}</p>
      ) : null}

      <div>
        <label
          htmlFor="login-email"
          className="block text-sm font-medium text-slate-800 dark:text-slate-200"
        >{tx("Email address")}</label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          {...register("email")}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/20 sm:text-sm"
          placeholder={emailPlaceholder}
        />
        {errors.email ? (
          <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
            {tx(errors.email.message ?? "")}
          </p>
        ) : null}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-slate-800 dark:text-slate-200"
          >{tx("Password")}</label>
          <Link
            href={
              portal ? `/forgot-password?portal=${portal}` : "/forgot-password"
            }
            className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
          >{tx("Forgot password?")}</Link>
        </div>
        <div className="relative mt-1.5">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            {...register("password")}
            className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-4 pr-11 text-base text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/20 sm:text-sm"
            placeholder={tx("Enter your password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={tx("Toggle visibility")}
            aria-pressed={showPassword}
            title={showPassword ? tx("Hide password") : tx("Show password")}
            className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password ? (
          <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
            {tx(errors.password.message ?? "")}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={
          isSubmitting ||
          isNavigating ||
          secondsLeft > 0 ||
          pendingVerificationToken !== null
        }
        className="tf-btn-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500 sm:text-sm"
      >
        {isSubmitting || isNavigating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{tx("Signing in...")}</>
        ) : (
          buttonLabel
        )}
      </button>

      {!portal || portal === "student" ? (
        <p className="text-center text-sm text-slate-600 dark:text-slate-400">{tx("New to Think_First?")}{" "}
          <Link
            href="/register"
            className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >{tx("Create student account")}</Link>
        </p>
      ) : portal === "teacher" ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">{tx("Teacher accounts are provisioned and approved by an authorized platform administrator. Public self-registration is disabled for instructor roles.")}</p>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">{tx("Restricted institutional portal. Only accounts with verified Admin privileges are permitted to sign in here.")}</p>
      )}
    </form>
  );
}
