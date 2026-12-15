import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, Integer, Boolean, Text, DateTime, ForeignKey, JSON
from sqlalchemy.orm import relationship
from .database import Base


def generate_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    full_name = Column(String(120), nullable=False)
    email = Column(String(150), unique=True, index=True, nullable=False)
    password_hash = Column(Text, nullable=False)
    role = Column(String(20), nullable=False, default="APPLICANT")  # APPLICANT, OFFICER, ADMIN
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    submissions = relationship("Submission", back_populates="applicant")


class FormTemplate(Base):
    __tablename__ = "form_templates"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    title_en = Column(String(150), nullable=False)
    title_ur = Column(String(150), nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    fields = relationship("FormField", back_populates="template", cascade="all, delete-orphan")
    submissions = relationship("Submission", back_populates="template")


class FormField(Base):
    __tablename__ = "form_fields"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    template_id = Column(String(36), ForeignKey("form_templates.id", ondelete="CASCADE"), nullable=False)
    field_order = Column(Integer, nullable=False)
    field_key = Column(String(60), nullable=False)
    label_en = Column(String(120), nullable=False)
    prompt_ur = Column(Text, nullable=False)
    validation_regex = Column(String(255), nullable=False)
    is_required = Column(Boolean, default=True)

    template = relationship("FormTemplate", back_populates="fields")


class Submission(Base):
    __tablename__ = "submissions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    template_id = Column(String(36), ForeignKey("form_templates.id"), nullable=False)
    applicant_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    status = Column(String(25), nullable=False, default="DRAFT")  # DRAFT, ESCALATED, SUBMITTED, APPROVED, REJECTED
    pdf_path = Column(Text, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    template = relationship("FormTemplate", back_populates="submissions")
    applicant = relationship("User", back_populates="submissions")
    responses = relationship("FieldResponse", back_populates="submission", cascade="all, delete-orphan")


class FieldResponse(Base):
    __tablename__ = "field_responses"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    submission_id = Column(String(36), ForeignKey("submissions.id", ondelete="CASCADE"), nullable=False)
    field_id = Column(String(36), ForeignKey("form_fields.id"), nullable=False)
    raw_transcript = Column(Text, nullable=True)
    normalized_value = Column(Text, nullable=True)
    audio_path = Column(String(255), nullable=True)
    attempt_count = Column(Integer, nullable=False, default=0)
    status = Column(String(25), nullable=False, default="PENDING")  # PENDING, AWAITING_CONFIRMATION, CONFIRMED, ESCALATED, OFFICER_VERIFIED

    submission = relationship("Submission", back_populates="responses")
    field = relationship("FormField")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    submission_id = Column(String(36), ForeignKey("submissions.id", ondelete="SET NULL"), nullable=True)
    actor_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(80), nullable=False)
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class CustomDocument(Base):
    __tablename__ = "custom_documents"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    applicant_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    title = Column(String(150), nullable=False, default="Uploaded Physical Form")
    original_image_path = Column(Text, nullable=False)
    completed_image_path = Column(Text, nullable=True)
    completed_pdf_path = Column(Text, nullable=True)
    # JSON list of placements: [{"id": "...", "label": "Full Name", "prompt_ur": "...", "x_pct": 0.35, "y_pct": 0.28, "value": "Owais Khan", "status": "CONFIRMED"}]
    placements_json = Column(JSON, default=list)
    status = Column(String(25), nullable=False, default="DRAFT")  # DRAFT, COMPLETED, APPROVED
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
