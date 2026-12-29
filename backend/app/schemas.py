from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# --- Auth ---
class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Literal["APPLICANT"] = "APPLICANT"

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class UserLogin(BaseModel):
    email: EmailStr
    password: str

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class UserOut(BaseModel):
    id: str
    full_name: str
    email: str
    role: str

    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Templates & Fields ---
class FormFieldOut(BaseModel):
    id: str
    field_order: int
    field_key: str
    label_en: str
    prompt_ur: str
    validation_regex: str
    is_required: bool

    model_config = ConfigDict(from_attributes=True)


class FormTemplateOut(BaseModel):
    id: str
    title_en: str
    title_ur: str
    is_active: bool
    fields: List[FormFieldOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# --- Submissions & Field Responses ---
class FieldResponseOut(BaseModel):
    id: str
    field_id: str
    raw_transcript: Optional[str] = None
    normalized_value: Optional[str] = None
    audio_path: Optional[str] = None
    attempt_count: int
    status: str

    model_config = ConfigDict(from_attributes=True)


class SubmissionOut(BaseModel):
    id: str
    template_id: str
    applicant_id: str
    status: str
    pdf_path: Optional[str] = None
    created_at: datetime
    responses: List[FieldResponseOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class OfficerReviewRequest(BaseModel):
    decision: str = Field(..., pattern="^(APPROVED|REJECTED)$")
    corrected_values: dict[str, str] = Field(default_factory=dict)  # field_id -> corrected string
    notes: Optional[str] = None
