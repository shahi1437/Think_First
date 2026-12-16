import { CardListSkeleton, Skeleton } from "@/components/ui/skeleton";

export default function StudentLessonsLoading() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <Skeleton className="h-4 w-44 rounded-md" />
        <Skeleton className="mt-3 h-8 w-72 max-w-full rounded-lg" />
        <Skeleton className="mt-2 h-4 w-2/3 rounded-md" />
        <Skeleton className="mt-4 h-2.5 w-full rounded-full" />
      </div>
      <CardListSkeleton count={4} label="Loading lessons..." />
    </div>
  );
}
