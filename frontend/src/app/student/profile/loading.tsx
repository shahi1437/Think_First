import { ProfileSkeleton } from "@/components/ui/skeleton";

export default function StudentProfileLoading() {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <ProfileSkeleton />
    </div>
  );
}
