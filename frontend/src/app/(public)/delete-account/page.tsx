import type { Metadata } from "next";
import { PolicyPage } from "@/features/policies/policy-page";

export const metadata: Metadata = { title: "Delete your account" };

export default async function DeleteAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string }>;
}) {
  const { done } = await searchParams;
  return <PolicyPage name="deleteAccount" notice={done === "1"} />;
}
