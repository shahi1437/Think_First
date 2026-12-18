import type { CertificateCardData } from "@/features/growth/certificate-card";
import type { ProblemCommentView } from "@/features/workspace/problem-qa-panel";
import { authHeaders, parseErrorResponse, safeFetch } from "@/lib/api/core";
import { publicEnv } from "@/lib/env";

export interface ProblemCommentListResponse {
  items: ProblemCommentView[];
  total: number;
  limit: number;
  offset: number;
}

export interface PublicCertificateVerificationView {
  verification_code: string;
  recipient_display_name: string;
  track_slug: string;
  language_slug: string;
  issued_at: string;
}

export async function fetchProblemComments(
  accessToken: string,
  problemId: string,
  limit = 25,
  offset = 0,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<ProblemCommentListResponse> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/problems/${encodeURIComponent(problemId)}/comments?limit=${limit}&offset=${offset}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as ProblemCommentListResponse;
}

export async function createProblemComment(
  accessToken: string,
  problemId: string,
  payload: { body: string; is_spoiler: boolean },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<ProblemCommentView> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/problems/${encodeURIComponent(problemId)}/comments`,
    {
      method: "POST",
      headers: {
        ...authHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as ProblemCommentView;
}

export async function reportProblemComment(
  accessToken: string,
  problemId: string,
  commentId: string,
  reason: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<{ status: string }> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/problems/${encodeURIComponent(problemId)}/comments/${encodeURIComponent(commentId)}/report`,
    {
      method: "POST",
      headers: {
        ...authHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason }),
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as { status: string };
}

export async function deleteProblemComment(
  accessToken: string,
  problemId: string,
  commentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/problems/${encodeURIComponent(problemId)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
}

export async function fetchMyCertificates(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CertificateCardData[]> {
  const res = await safeFetch(`${baseUrl}/api/v1/certificates`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as CertificateCardData[];
}

export async function updateCertificateVisibility(
  accessToken: string,
  certificateId: string,
  isPublic: boolean,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CertificateCardData> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/certificates/${encodeURIComponent(certificateId)}/visibility`,
    {
      method: "PATCH",
      headers: {
        ...authHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ is_public: isPublic }),
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as CertificateCardData;
}

export async function verifyPublicCertificate(
  verificationCode: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<PublicCertificateVerificationView> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/certificates/verify/${encodeURIComponent(verificationCode)}`,
    { cache: "no-store" },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as PublicCertificateVerificationView;
}
