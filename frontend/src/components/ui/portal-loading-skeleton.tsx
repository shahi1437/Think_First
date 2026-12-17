export function PortalLoadingSkeleton({
  title,
  variant = "dashboard",
}: {
  title?: string;
  variant?: "dashboard" | "list" | "table";
} = {}) {
  return (
    <div
      aria-busy="true"
      aria-label={title ? `Loading ${title}` : "Loading page content"}
      className="space-y-6"
    >
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        {title ? (
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h1>
        ) : (
          <>
            <div className="tf-skeleton h-4 w-36 rounded-md" />
            <div className="tf-skeleton mt-3 h-8 w-80 max-w-full rounded-lg" />
          </>
        )}
        <div className="tf-skeleton mt-3 h-4 w-2/3 rounded-md" />
        {variant === "dashboard" ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="tf-skeleton h-24 rounded-2xl border border-slate-100 dark:border-slate-800"
              />
            ))}
          </div>
        ) : null}
      </div>

      {variant === "table" ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="tf-skeleton h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : variant === "list" ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="tf-skeleton h-4 w-32 rounded-md" />
              <div className="tf-skeleton mt-3 h-5 w-2/3 rounded-md" />
              <div className="tf-skeleton mt-3 h-4 w-full rounded-md" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-44 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="tf-skeleton h-4 w-28 rounded-md" />
              <div className="tf-skeleton mt-3 h-6 w-3/4 rounded-md" />
              <div className="tf-skeleton mt-3 h-4 w-full rounded-md" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
