import type { Metadata } from "next";
import { PolicyPage } from "@/features/policies/policy-page";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return <PolicyPage name="privacy" />;
}
