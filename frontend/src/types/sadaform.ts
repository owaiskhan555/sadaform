export type UserRole = "APPLICANT" | "OFFICER" | "ADMIN";

export type FieldStatus =
  | "PENDING"
  | "AWAITING_CONFIRMATION"
  | "CONFIRMED"
  | "ESCALATED"
  | "OFFICER_VERIFIED";

export type SubmissionStatus =
  | "DRAFT"
  | "ESCALATED"
  | "SUBMITTED"
  | "APPROVED"
  | "REJECTED";

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface FormField {
  id: string;
  field_order: number;
  field_key: string;
  label_en: string;
  prompt_ur: string;
  validation_regex: string;
  is_required: boolean;
}

export interface FormTemplate {
  id: string;
  title_en: string;
  title_ur: string;
  is_active: boolean;
  fields: FormField[];
}

export interface FieldResponse {
  id: string;
  field_id: string;
  raw_transcript: string | null;
  normalized_value: string | null;
  audio_path: string | null;
  attempt_count: number;
  status: FieldStatus;
}

export interface Submission {
  id: string;
  template_id: string;
  applicant_id: string;
  status: SubmissionStatus;
  pdf_path: string | null;
  created_at: string;
  responses: FieldResponse[];
}

export interface VoiceAttemptResult {
  response: FieldResponse;
  is_valid: boolean;
  feedback_ur: string;
  feedback_audio_url: string;
}

export interface AuditLog {
  id: string;
  submission_id: string | null;
  actor_id: string | null;
  action: string;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface OcrAutofillResult {
  image_url: string;
  ocr_available: boolean;
  raw_lines: string[];
  extracted_fields: Record<string, string>;
  updated_fields: string[];
  submission: Submission;
}

export interface CustomFieldPlacement {
  id: string;
  label: string;
  prompt_ur: string;
  x_pct: number;
  y_pct: number;
  value: string;
  status: string;
}

export interface CustomDocument {
  id: string;
  applicant_id: string;
  title: string;
  original_image_path: string;
  completed_image_path: string | null;
  completed_pdf_path: string | null;
  placements_json: CustomFieldPlacement[];
  status: "DRAFT" | "COMPLETED" | "APPROVED";
  created_at: string;
}

export interface AdminStats {
  total_users: number;
  total_templates: number;
  total_submissions: number;
  escalated_submissions: number;
  approved_submissions: number;
  custom_documents: number;
  audit_events: number;
}

export interface AdminFieldCreate {
  field_order: number;
  field_key: string;
  label_en: string;
  prompt_ur: string;
  validation_regex: string;
}
