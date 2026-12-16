import type { Metadata } from "next";
import { PolicyPage } from "@/features/policies/policy-page";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return <PolicyPage name="terms" />;
}
