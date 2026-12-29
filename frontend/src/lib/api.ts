import {
  AdminFieldCreate,
  AdminStats,
  AuditLog,
  CustomDocument,
  CustomFieldPlacement,
  FieldResponse,
  FormTemplate,
  OcrAutofillResult,
  Submission,
  TokenResponse,
  User,
  UserRole,
  VoiceAttemptResult,
} from "@/types/sadaform";

const rawApiBase = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const API_BASE =
  /^https?:\/\//i.test(rawApiBase) || rawApiBase.startsWith("/")
    ? rawApiBase
    : `${/^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(rawApiBase) ? "http" : "https"}://${rawApiBase}`;

export function mediaUrl(relativePath: string | null | undefined): string {
  if (!relativePath) return "";
  if (/^https?:\/\//i.test(relativePath) || relativePath.startsWith("//")) {
    return relativePath;
  }
  return `${API_BASE}${relativePath.startsWith("/") ? "" : "/"}${relativePath}`;
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("sadaform_token");
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem("sadaform_user");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveAuthSession(data: TokenResponse): void {
  localStorage.setItem("sadaform_token", data.access_token);
  localStorage.setItem("sadaform_user", JSON.stringify(data.user));
}

export function clearAuthSession(): void {
  localStorage.removeItem("sadaform_token");
  localStorage.removeItem("sadaform_user");
}

let guestRecoveryPromise: Promise<TokenResponse> | null = null;

async function recoverGuestSession(): Promise<TokenResponse> {
  if (!guestRecoveryPromise) {
    guestRecoveryPromise = (async () => {
      clearAuthSession();
      const guestRes = await fetch(`${API_BASE}/api/auth/guest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!guestRes.ok) {
        throw new Error(`HTTP ${guestRes.status}`);
      }
      const data = (await guestRes.json()) as TokenResponse;
      saveAuthSession(data);
      return data;
    })().finally(() => {
      guestRecoveryPromise = null;
    });
  }
  return guestRecoveryPromise;
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  retried = false
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });

  if (res.status === 401 && !retried && !path.startsWith("/api/auth/")) {
    try {
      await recoverGuestSession();
    } catch {
      clearAuthSession();
      if (typeof window !== "undefined" && window.location) {
        window.location.href = "/";
      }
      throw new Error("Session expired. Please sign in or continue as guest.");
    }
    return apiFetch<T>(path, init, true);
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      detail = errBody.detail || detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const sadaApi = {
  // Auth
  login: (email: string, password: string) =>
    apiFetch<TokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  registerUser: (fullName: string, email: string, password: string, role: UserRole) =>
    apiFetch<TokenResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ full_name: fullName, email, password, role }),
    }),

  continueAsGuest: async () => {
    const data = await apiFetch<TokenResponse>("/api/auth/guest", {
      method: "POST",
    });
    saveAuthSession(data);
    return data;
  },

  // Templates & Prompts
  getTemplates: () => apiFetch<FormTemplate[]>("/api/templates"),

  getPromptAudio: (fieldId: string) =>
    apiFetch<{ field_id: string; prompt_ur: string; audio_url: string }>(
      `/api/fields/${fieldId}/prompt-audio`
    ),

  // Submissions & Voice Validation
  startSubmission: (templateId: string) => {
    const fd = new FormData();
    fd.append("template_id", templateId);
    return apiFetch<Submission>("/api/submissions", { method: "POST", body: fd });
  },

  listSubmissions: () => apiFetch<Submission[]>("/api/submissions"),

  getSubmission: (id: string) => apiFetch<Submission>(`/api/submissions/${id}`),

  submitVoiceAttempt: (submissionId: string, fieldId: string, audioBlob: Blob) => {
    const ext = audioBlob.type.includes("wav") ? "wav" : "webm";
    const fd = new FormData();
    fd.append("audio_file", audioBlob, `recording.${ext}`);
    return apiFetch<VoiceAttemptResult>(
      `/api/submissions/${submissionId}/fields/${fieldId}/voice`,
      { method: "POST", body: fd }
    );
  },

  submitTextAttempt: (submissionId: string, fieldId: string, spokenOrTypedText: string) =>
    apiFetch<VoiceAttemptResult>(
      `/api/submissions/${submissionId}/fields/${fieldId}/text`,
      {
        method: "POST",
        body: JSON.stringify({ spoken_or_typed_text: spokenOrTypedText }),
      }
    ),

  speakUrdu: (textUr: string) =>
    apiFetch<{ text_ur: string; audio_url: string }>("/api/voice/speak", {
      method: "POST",
      body: JSON.stringify({ text_ur: textUr }),
    }),

  quickTranscribeUrdu: async (audioBlob: Blob, fieldLabel: string = "") => {
    const ext = audioBlob.type.includes("wav") ? "wav" : "webm";
    const fd = new FormData();
    fd.append("audio_file", audioBlob, `snippet.${ext}`);
    fd.append("field_label", fieldLabel);
    const data = await apiFetch<{
      raw_transcript?: string;
      transcript?: string;
      english_value?: string;
      feedback_ur: string;
      feedback_audio_url: string;
    }>("/api/voice/quick-transcribe", { method: "POST", body: fd });

    const raw = data.raw_transcript ?? data.transcript ?? "";
    const english = data.english_value ?? raw;
    return {
      raw_transcript: raw,
      english_value: english,
      feedback_ur: data.feedback_ur,
      feedback_audio_url: data.feedback_audio_url,
    };
  },

  confirmField: (submissionId: string, fieldId: string) =>
    apiFetch<FieldResponse>(
      `/api/submissions/${submissionId}/fields/${fieldId}/confirm`,
      { method: "POST" }
    ),

  finalizeSubmission: (submissionId: string) =>
    apiFetch<Submission>(`/api/submissions/${submissionId}/finalize`, {
      method: "POST",
    }),

  // Officer Review
  reviewSubmission: (
    submissionId: string,
    decision: "APPROVED" | "REJECTED",
    correctedValues: Record<string, string>,
    notes: string
  ) =>
    apiFetch<Submission>(`/api/submissions/${submissionId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision, corrected_values: correctedValues, notes }),
    }),

  // Document Vision & Custom Paper Form Completion
  ocrAutofillSubmission: (submissionId: string, imageFile: File) => {
    const fd = new FormData();
    fd.append("document_image", imageFile);
    return apiFetch<OcrAutofillResult>(`/api/documents/ocr-autofill/${submissionId}`, {
      method: "POST",
      body: fd,
    });
  },

  uploadCustomDocument: (title: string, imageFile: File) => {
    const fd = new FormData();
    fd.append("title", title);
    fd.append("document_image", imageFile);
    return apiFetch<CustomDocument>("/api/documents/custom-forms", {
      method: "POST",
      body: fd,
    });
  },

  listCustomDocuments: () => apiFetch<CustomDocument[]>("/api/documents/custom-forms"),

  saveAndRenderCustomDocument: (
    docId: string,
    title: string,
    placements: CustomFieldPlacement[]
  ) =>
    apiFetch<CustomDocument>(`/api/documents/custom-forms/${docId}`, {
      method: "PUT",
      body: JSON.stringify({ title, placements }),
    }),

  // Admin Management
  getAdminStats: () => apiFetch<AdminStats>("/api/admin/stats"),

  createTemplate: (titleEn: string, titleUr: string, fields: AdminFieldCreate[]) =>
    apiFetch<FormTemplate>("/api/admin/templates", {
      method: "POST",
      body: JSON.stringify({ title_en: titleEn, title_ur: titleUr, fields }),
    }),

  archiveTemplate: (templateId: string) =>
    apiFetch<{ status: string; id: string }>(`/api/admin/templates/${templateId}`, {
      method: "DELETE",
    }),

  listUsers: () => apiFetch<User[]>("/api/admin/users"),

  updateUserRole: (userId: string, role: UserRole) =>
    apiFetch<User>(`/api/admin/users/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  getAuditLogs: () => apiFetch<AuditLog[]>("/api/audit-logs"),
};
