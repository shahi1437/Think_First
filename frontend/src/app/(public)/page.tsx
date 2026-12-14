import { LandingContent } from "@/components/landing/landing-content";

const EDUCATIONAL_ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "EducationalOrganization",
  name: "Think First",
  alternateName: "CodeMentor AI",
  description:
    "Free bilingual (Bangla & English) adaptive coding platform with visual lessons, sandboxed code execution, and Socratic AI debugging hints.",
  availableLanguage: ["Bengali", "English"],
  isAccessibleForFree: true,
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(EDUCATIONAL_ORG_JSON_LD),
        }}
      />
      <LandingContent />
    </>
  );
}
