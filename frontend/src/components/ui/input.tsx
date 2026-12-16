import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = "", ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`min-h-[44px] w-full rounded-xl border bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 ${
        hasError
          ? "border-rose-400 focus-visible:ring-rose-500 dark:border-rose-500"
          : "border-slate-300 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-600"
      } ${className}`.trim()}
      {...props}
    />
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError = false, className = "", children, ...props },
  ref,
) {
  return (
    <select
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`min-h-[44px] w-full rounded-xl border bg-white px-3.5 py-2 text-sm text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-900 dark:text-slate-100 ${
        hasError
          ? "border-rose-400 focus-visible:ring-rose-500 dark:border-rose-500"
          : "border-slate-300 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-600"
      } ${className}`.trim()}
      {...props}
    >
      {children}
    </select>
  );
});
