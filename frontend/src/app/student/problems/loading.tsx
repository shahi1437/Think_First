import { CardListSkeleton, Skeleton } from "@/components/ui/skeleton";

export default function StudentProblemsLoading() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <Skeleton className="h-4 w-44 rounded-md" />
        <Skeleton className="mt-2 h-7 w-80 max-w-full rounded-lg" />
        <Skeleton className="mt-2 h-4 w-2/3 rounded-md" />
      </div>
      <CardListSkeleton count={4} label="Loading published problems..." />
    </div>
  );
}
