"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  formatRecoveryOtpError,
  formatRecoveryRequestError,
} from "@/lib/auth/auth-helpers";
import { PORTAL_LOGIN_PATHS } from "@/lib/auth/roles";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { RoleName } from "@/types/identity";

const recoverySchema = z.object({
  email: z.email("Please enter a valid email address."),
});

type RecoveryValues = z.infer<typeof recoverySchema>;

interface ForgotPasswordFormProps {
  portal?: RoleName;
}

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_LENGTH = 6;

function sanitizeOtpInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

export function ForgotPasswordForm({ portal }: ForgotPasswordFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpValidationError, setOtpValidationError] = useState<string | null>(
    null,
  );
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);

  const backLoginPath = portal ? PORTAL_LOGIN_PATHS[portal] : "/login";
  const resetPasswordPath = portal
    ? `/reset-password?portal=${portal}`
    : "/reset-password";

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RecoveryValues>({
    resolver: zodResolver(recoverySchema),
    defaultValues: { email: "" },
  });

  async function requestRecoveryOtp(email: string): Promise<string | null> {
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      return formatRecoveryRequestError(error.message);
    }
    return null;
  }

  async function onSubmit(values: RecoveryValues) {
    setServerError(null);
    setResendNotice(null);
    setOtpCode("");
    setOtpValidationError(null);
    const normalizedEmail = values.email.trim().toLowerCase();
    try {
      const errorMessage = await requestRecoveryOtp(normalizedEmail);
      if (errorMessage) {
        setServerError(errorMessage);
        return;
      }
      setSubmittedEmail(normalizedEmail);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? formatRecoveryRequestError(err.message)
          : "Unable to request a verification code right now.",
      );
    }
  }

  async function handleVerifyOtp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!submittedEmail || verifying) return;

    setServerError(null);
    setResendNotice(null);

    const sanitized = sanitizeOtpInput(otpCode);
    if (sanitized !== otpCode) {
      setOtpCode(sanitized);
    }

    if (!/^\d{6}$/.test(sanitized)) {
      setOtpValidationError(
        "Please enter the 6-digit verification code from your email.",
      );
      return;
    }

    setOtpValidationError(null);
    setVerifying(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.verifyOtp({
        email: submittedEmail,
        token: sanitized,
        type: "recovery",
      });
      if (error) {
        setServerError(formatRecoveryOtpError(error.message));
        return;
      }
      router.push(resetPasswordPath);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? formatRecoveryOtpError(err.message)
          : "Unable to verify your 6-digit code right now.",
      );
    } finally {
      setVerifying(false);
    }
  }

  async function handleResend() {
    if (!submittedEmail || resendCooldown > 0 || resending || verifying) return;
    setResending(true);
    setResendNotice(null);
    setServerError(null);
    setOtpValidationError(null);
    try {
      const errorMessage = await requestRecoveryOtp(submittedEmail);
      if (errorMessage) {
        setServerError(errorMessage);
      } else {
        setOtpCode("");
        setResendNotice(
          "A new 6-digit verification code has been requested. Use only the most recent code.",
        );
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } catch (err) {
      setServerError(
        err instanceof Error
          ? formatRecoveryRequestError(err.message)
          : "Unable to resend a verification code right now.",
      );
    } finally {
      setResending(false);
    }
  }

  function handleChangeEmail() {
    setSubmittedEmail(null);
    setOtpCode("");
    setOtpValidationError(null);
    setServerError(null);
    setResendNotice(null);
    setResendCooldown(0);
  }

  if (submittedEmail) {
    return (
      <div className="space-y-4">
        <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950 dark:border-teal-500/30 dark:bg-teal-950/30 dark:text-teal-100">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2
              className="h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400"
              aria-hidden="true"
            />
            <span>Verification code sent</span>
          </div>
          <p className="leading-relaxed">
            If an account exists with this email address, a 6-digit verification
            code has been sent. Check your inbox (and spam or promotions folder)
            and enter the code below.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/80 bg-white/80 px-3 py-2 text-xs text-slate-700 dark:border-teal-500/20 dark:bg-slate-950/50 dark:text-slate-300">
            <span className="truncate font-medium">{submittedEmail}</span>
            <button
              type="button"
              onClick={handleChangeEmail}
              disabled={verifying || resending}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-blue-700 hover:underline disabled:cursor-not-allowed disabled:opacity-60 dark:text-blue-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Change email
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            void handleVerifyOtp(e);
          }}
          noValidate
          className="space-y-4"
        >
          {serverError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <span>{serverError}</span>
            </div>
          ) : null}

          {resendNotice ? (
            <p
              role="status"
              className="rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900 dark:border-teal-500/30 dark:bg-teal-950/30 dark:text-teal-200"
            >
              {resendNotice}
            </p>
          ) : null}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="recovery-otp"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                6-digit verification code
              </label>
              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {otpCode.length}/{OTP_LENGTH} digits
              </span>
            </div>
            <input
              id="recovery-otp"
              name="otp"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={OTP_LENGTH}
              value={otpCode}
              onChange={(e) => {
                const next = sanitizeOtpInput(e.target.value);
                setOtpCode(next);
                if (otpValidationError) setOtpValidationError(null);
                if (serverError) setServerError(null);
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text");
                if (pasted) {
                  e.preventDefault();
                  const next = sanitizeOtpInput(pasted);
                  setOtpCode(next);
                  if (otpValidationError) setOtpValidationError(null);
                  if (serverError) setServerError(null);
                }
              }}
              disabled={verifying}
              aria-invalid={otpValidationError ? "true" : "false"}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-mono text-xl font-semibold tracking-[0.4em] text-slate-900 placeholder:tracking-[0.35em] placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/20"
              placeholder="000000"
            />
            {otpValidationError ? (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {otpValidationError}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Enter the 6-digit code sent to your email. Codes expire shortly
                and can only be used once.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={verifying}
            className="tf-btn-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {verifying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Verifying code...
              </>
            ) : (
              "Verify code"
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={resendCooldown > 0 || resending || verifying}
            onClick={() => {
              void handleResend();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {resending
              ? "Sending..."
              : resendCooldown > 0
                ? `Resend in ${resendCooldown}s`
                : "Resend code"}
          </button>

          <Link
            href={backLoginPath}
            className="text-sm font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      noValidate
      className="space-y-4"
    >
      {serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          />
          <span>{serverError}</span>
        </div>
      ) : null}

      <div>
        <label
          htmlFor="reset-email"
          className="block text-sm font-medium text-slate-800 dark:text-slate-200"
        >
          Account email
        </label>
        <input
          id="reset-email"
          type="email"
          autoComplete="email"
          {...register("email")}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/20 sm:text-sm"
          placeholder="you@university.edu"
        />
        {errors.email ? (
          <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="tf-btn-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Sending verification code...
          </>
        ) : (
          "Send verification code"
        )}
      </button>

      <p className="text-center text-sm text-slate-600 dark:text-slate-400">
        Remembered your password?{" "}
        <Link
          href={backLoginPath}
          className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
        >
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
