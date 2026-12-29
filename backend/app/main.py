import os
import traceback
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import List
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from .auth import (
    create_access_token,
    get_current_user,
    hash_password,
    require_role,
    verify_password,
)
from .database import Base, SessionLocal, engine, get_db
from .models import (
    AuditLog,
    CustomDocument,
    FieldResponse,
    FormField,
    FormTemplate,
    Submission,
    User,
)
from .schemas import (
    FieldResponseOut,
    FormTemplateOut,
    OfficerReviewRequest,
    SubmissionOut,
    TokenResponse,
    UserCreate,
    UserLogin,
    UserOut,
)
from .seed import seed_initial_data
from .services.document_service import (
    DOCS_DIR,
    _to_native_json,
    detect_form_fields_from_image,
    extract_fields_from_image,
    render_completed_document,
)
from .services.pdf_service import generate_official_pdf
from .services.validation_service import evaluate_field_attempt, normalize_spoken_value
from .services.voice_service import (
    MEDIA_DIR,
    UPLOADS_DIR,
    synthesize_urdu_tts,
    transcribe_urdu_audio,
    urdu_script_to_english,
)


def _ensure_media_dirs() -> None:
    for subdir in ("documents", "pdfs", "tts", "uploads"):
        (MEDIA_DIR / subdir).mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    _ensure_media_dirs()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="SadaForm API",
    description="Urdu Voice-Guided Form-Filling & Deterministic English PDF Governance API",
    version="2.0.0",
    lifespan=lifespan,
)

# Allow Vercel production/preview deployments, configured FRONTEND_URL, and local dev ports
frontend_origin = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
allow_origins = ["https://sadaform.vercel.app"]
if frontend_origin and frontend_origin not in allow_origins:
    allow_origins.append(frontend_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_origin_regex=r"https://.*\.vercel\.app|http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    traceback.print_exc()
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc)},
        headers={"Access-Control-Allow-Origin": "*"},
    )


_ensure_media_dirs()
# Serve generated TTS prompts, uploaded audio clips, documents, and official PDFs
app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")


# --- Request / Response Schemas ---
class TextAttemptRequest(BaseModel):
    spoken_or_typed_text: str


class VoiceAttemptResult(BaseModel):
    response: FieldResponseOut
    is_valid: bool
    feedback_ur: str
    feedback_audio_url: str


class PromptAudioOut(BaseModel):
    field_id: str
    prompt_ur: str
    audio_url: str


class AuditLogOut(BaseModel):
    id: str
    submission_id: str | None
    actor_id: str | None
    action: str
    metadata_json: dict
    created_at: str


class CustomFieldPlacement(BaseModel):
    id: str
    label: str
    prompt_ur: str
    x_pct: float
    y_pct: float
    value: str = ""
    status: str = "PENDING"


class UpdateCustomPlacementsRequest(BaseModel):
    title: str | None = None
    placements: List[CustomFieldPlacement]


class AdminFieldCreate(BaseModel):
    field_order: int
    field_key: str
    label_en: str
    prompt_ur: str
    validation_regex: str


class AdminTemplateCreate(BaseModel):
    title_en: str
    title_ur: str
    fields: List[AdminFieldCreate]


class AdminRoleUpdate(BaseModel):
    role: str


def _ensure_applicant_owns_resource(applicant_id: str, current_user: User) -> None:
    if current_user.role == "APPLICANT" and applicant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")


# ========================
# 1. AUTHENTICATION & RBAC
# ========================
@app.post("/api/auth/register", response_model=TokenResponse, tags=["Auth"])
def register(payload: UserCreate, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    if db.query(User).filter(func.lower(User.email) == normalized_email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        full_name=payload.full_name,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@app.post("/api/auth/login", response_model=TokenResponse, tags=["Auth"])
def login(payload: UserLogin, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    user = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(user.id, user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@app.get("/api/auth/me", response_model=UserOut, tags=["Auth"])
def me(current_user: User = Depends(get_current_user)):
    return current_user


# ===========================
# 2. TEMPLATES & URDU PROMPTS
# ===========================
@app.get("/api/templates", response_model=List[FormTemplateOut], tags=["Templates"])
def list_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    templates = db.query(FormTemplate).filter(FormTemplate.is_active == True).all()
    for t in templates:
        t.fields.sort(key=lambda f: f.field_order)
    return templates


@app.get("/api/fields/{field_id}/prompt-audio", response_model=PromptAudioOut, tags=["Voice"])
async def get_field_prompt_audio(
    field_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    field = db.query(FormField).filter(FormField.id == field_id).first()
    if not field:
        raise HTTPException(status_code=404, detail="Form field not found")
    audio_url = await synthesize_urdu_tts(field.prompt_ur)
    return PromptAudioOut(field_id=field.id, prompt_ur=field.prompt_ur, audio_url=audio_url)


# ==========================================
# 3. SUBMISSIONS & VOICE VALIDATION PIPELINE
# ==========================================
@app.post("/api/submissions", response_model=SubmissionOut, tags=["Submissions"])
def start_submission(
    template_id: str = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    template = db.query(FormTemplate).filter(FormTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    sub = Submission(template_id=template.id, applicant_id=current_user.id, status="DRAFT")
    db.add(sub)
    db.flush()

    for field in sorted(template.fields, key=lambda f: f.field_order):
        db.add(FieldResponse(submission_id=sub.id, field_id=field.id, status="PENDING"))

    db.add(
        AuditLog(
            submission_id=sub.id,
            actor_id=current_user.id,
            action="SUBMISSION_STARTED",
            metadata_json={"template_id": template.id},
        )
    )
    db.commit()
    db.refresh(sub)
    return sub


@app.get("/api/submissions", response_model=List[SubmissionOut], tags=["Submissions"])
def list_submissions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Submission)
    if current_user.role == "APPLICANT":
        query = query.filter(Submission.applicant_id == current_user.id)
    return query.order_by(Submission.created_at.desc()).all()


@app.get("/api/submissions/{submission_id}", response_model=SubmissionOut, tags=["Submissions"])
def get_submission(
    submission_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    if current_user.role == "APPLICANT" and sub.applicant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    return sub


@app.post(
    "/api/submissions/{submission_id}/fields/{field_id}/voice",
    response_model=VoiceAttemptResult,
    tags=["Voice"],
)
async def submit_voice_attempt(
    submission_id: str,
    field_id: str,
    audio_file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    if current_user.role == "APPLICANT" and sub.applicant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    resp = (
        db.query(FieldResponse)
        .filter(FieldResponse.submission_id == submission_id, FieldResponse.field_id == field_id)
        .first()
    )
    field = db.query(FormField).filter(FormField.id == field_id).first()
    if not resp or not field:
        raise HTTPException(status_code=404, detail="Field response not found")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    ext = Path(audio_file.filename or "clip.webm").suffix or ".webm"
    saved_name = f"{submission_id}_{field.field_key}_{uuid.uuid4().hex[:8]}{ext}"
    disk_path = UPLOADS_DIR / saved_name
    content = await audio_file.read()
    disk_path.write_bytes(content)

    transcript = transcribe_urdu_audio(str(disk_path)) or ""
    if field.field_key == "full_name" and transcript:
        transcript = urdu_script_to_english(transcript)

    updated_resp, is_valid, feedback_ur = evaluate_field_attempt(
        db=db,
        submission=sub,
        field=field,
        response=resp,
        raw_transcript=transcript,
        actor_id=current_user.id,
        audio_path=f"/media/uploads/{saved_name}",
    )
    feedback_audio_url = await synthesize_urdu_tts(feedback_ur)
    return VoiceAttemptResult(
        response=FieldResponseOut.model_validate(updated_resp),
        is_valid=is_valid,
        feedback_ur=feedback_ur,
        feedback_audio_url=feedback_audio_url,
    )


@app.post(
    "/api/submissions/{submission_id}/fields/{field_id}/text",
    response_model=VoiceAttemptResult,
    tags=["Voice"],
)
async def submit_text_attempt(
    submission_id: str,
    field_id: str,
    payload: TextAttemptRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    resp = (
        db.query(FieldResponse)
        .filter(FieldResponse.submission_id == submission_id, FieldResponse.field_id == field_id)
        .first()
    )
    field = db.query(FormField).filter(FormField.id == field_id).first()
    if not sub or not resp or not field:
        raise HTTPException(status_code=404, detail="Submission or field not found")
    _ensure_applicant_owns_resource(sub.applicant_id, current_user)

    updated_resp, is_valid, feedback_ur = evaluate_field_attempt(
        db=db,
        submission=sub,
        field=field,
        response=resp,
        raw_transcript=payload.spoken_or_typed_text,
        actor_id=current_user.id,
    )
    feedback_audio_url = await synthesize_urdu_tts(feedback_ur)
    return VoiceAttemptResult(
        response=FieldResponseOut.model_validate(updated_resp),
        is_valid=is_valid,
        feedback_ur=feedback_ur,
        feedback_audio_url=feedback_audio_url,
    )


@app.post(
    "/api/submissions/{submission_id}/fields/{field_id}/confirm",
    response_model=FieldResponseOut,
    tags=["Submissions"],
)
def confirm_field_response(
    submission_id: str,
    field_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    resp = (
        db.query(FieldResponse)
        .filter(FieldResponse.submission_id == submission_id, FieldResponse.field_id == field_id)
        .first()
    )
    if not resp:
        raise HTTPException(status_code=404, detail="Field response not found")
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    _ensure_applicant_owns_resource(sub.applicant_id, current_user)
    if resp.status != "AWAITING_CONFIRMATION":
        raise HTTPException(
            status_code=400,
            detail=f"Cannot confirm field in state '{resp.status}'. Must be AWAITING_CONFIRMATION.",
        )
    resp.status = "CONFIRMED"
    db.add(
        AuditLog(
            submission_id=submission_id,
            actor_id=current_user.id,
            action="FIELD_CONFIRMED_BY_APPLICANT",
            metadata_json={"field_id": field_id, "value": resp.normalized_value},
        )
    )
    db.commit()
    db.refresh(resp)
    return resp


@app.post("/api/submissions/{submission_id}/finalize", response_model=SubmissionOut, tags=["Submissions"])
def finalize_submission(
    submission_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    _ensure_applicant_owns_resource(sub.applicant_id, current_user)

    statuses = {r.status for r in sub.responses}
    if "PENDING" in statuses or "AWAITING_CONFIRMATION" in statuses:
        raise HTTPException(
            status_code=400,
            detail="All fields must be CONFIRMED or ESCALATED before finalizing.",
        )

    if "ESCALATED" in statuses:
        sub.status = "ESCALATED"
    else:
        sub.status = "SUBMITTED"
        generate_official_pdf(db, sub, current_user.id)

    db.add(
        AuditLog(
            submission_id=sub.id,
            actor_id=current_user.id,
            action=f"SUBMISSION_FINALIZED_{sub.status}",
            metadata_json={},
        )
    )
    db.commit()
    db.refresh(sub)
    return sub


# ======================================
# 4. OFFICER GOVERNANCE & PDF EXPORT
# ======================================
@app.post("/api/submissions/{submission_id}/review", response_model=SubmissionOut, tags=["Officer"])
def officer_review_submission(
    submission_id: str,
    payload: OfficerReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("OFFICER", "ADMIN")),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")

    for resp in sub.responses:
        if resp.field_id in payload.corrected_values:
            resp.normalized_value = payload.corrected_values[resp.field_id]
            resp.status = "OFFICER_VERIFIED"
        elif resp.status == "ESCALATED" and payload.decision == "APPROVED":
            resp.status = "OFFICER_VERIFIED"

    sub.status = payload.decision
    if payload.decision == "APPROVED":
        generate_official_pdf(db, sub, current_user.id)

    db.add(
        AuditLog(
            submission_id=sub.id,
            actor_id=current_user.id,
            action=f"OFFICER_{payload.decision}",
            metadata_json={"notes": payload.notes or "", "corrections": payload.corrected_values},
        )
    )
    db.commit()
    db.refresh(sub)
    return sub


@app.get("/api/submissions/{submission_id}/pdf", tags=["PDF"])
def get_or_generate_pdf(
    submission_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    if current_user.role == "APPLICANT" and sub.applicant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    try:
        pdf_url = sub.pdf_path or generate_official_pdf(db, sub, current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {"submission_id": sub.id, "status": sub.status, "pdf_url": pdf_url}


@app.get("/api/audit-logs", response_model=List[AuditLogOut], tags=["Admin"])
def list_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("OFFICER", "ADMIN")),
):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(100).all()
    return [
        AuditLogOut(
            id=log.id,
            submission_id=log.submission_id,
            actor_id=log.actor_id,
            action=log.action,
            metadata_json=log.metadata_json or {},
            created_at=log.created_at.isoformat() if log.created_at else "",
        )
        for log in logs
    ]


# ==========================================================
# 5. DOCUMENT VISION (OCR AUTO-FILL & PAPER FORM COMPLETION)
# ==========================================================
@app.post("/api/documents/ocr-autofill/{submission_id}", tags=["Documents"])
async def ocr_autofill_submission(
    submission_id: str,
    document_image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    _ensure_applicant_owns_resource(sub.applicant_id, current_user)

    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    ext = Path(document_image.filename or "doc.png").suffix or ".png"
    saved_name = f"ocr_{submission_id}_{uuid.uuid4().hex[:8]}{ext}"
    disk_path = DOCS_DIR / saved_name
    disk_path.write_bytes(await document_image.read())

    ocr_result = _to_native_json(extract_fields_from_image(str(disk_path)))
    extracted_map: dict = _to_native_json(ocr_result["extracted_fields"])

    updated_fields = []
    for resp in sub.responses:
        key = resp.field.field_key
        if key in extracted_map and resp.status not in ("CONFIRMED", "OFFICER_VERIFIED"):
            resp.raw_transcript = f"[OCR Scan] {extracted_map[key]}"
            resp.normalized_value = extracted_map[key]
            resp.status = "AWAITING_CONFIRMATION"
            updated_fields.append(key)

    db.add(
        AuditLog(
            submission_id=sub.id,
            actor_id=current_user.id,
            action="DOCUMENT_OCR_AUTOFILLED",
            metadata_json=_to_native_json(
                {"extracted": extracted_map, "updated_fields": updated_fields}
            ),
        )
    )
    db.commit()
    db.refresh(sub)
    return {
        "image_url": f"/media/documents/{saved_name}",
        "ocr_available": bool(ocr_result["ocr_available"]),
        "raw_lines": _to_native_json(ocr_result["raw_lines"]),
        "extracted_fields": extracted_map,
        "updated_fields": updated_fields,
        "submission": SubmissionOut.model_validate(sub),
    }


@app.post("/api/documents/custom-forms", tags=["Documents"])
async def upload_blank_document_form(
    title: str = Form("Uploaded Physical Form"),
    document_image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    ext = Path(document_image.filename or "form.png").suffix or ".png"
    doc_id = str(uuid.uuid4())
    saved_name = f"blank_{doc_id}{ext}"
    disk_path = DOCS_DIR / saved_name
    disk_path.write_bytes(await document_image.read())

    # Automatically detect all printed form fields & Urdu questions from the image
    starter_placements = _to_native_json(detect_form_fields_from_image(str(disk_path)))

    doc = CustomDocument(
        id=doc_id,
        applicant_id=current_user.id,
        title=title,
        original_image_path=f"/media/documents/{saved_name}",
        placements_json=_to_native_json(starter_placements),
        status="DRAFT",
    )
    db.add(doc)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="CUSTOM_DOCUMENT_UPLOADED",
            metadata_json=_to_native_json(
                {
                    "document_id": doc_id,
                    "title": title,
                    "detected_fields": len(starter_placements),
                }
            ),
        )
    )
    db.commit()
    db.refresh(doc)
    return doc


@app.get("/api/documents/custom-forms", tags=["Documents"])
def list_custom_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(CustomDocument)
    if current_user.role == "APPLICANT":
        q = q.filter(CustomDocument.applicant_id == current_user.id)
    return q.order_by(CustomDocument.created_at.desc()).all()


@app.put("/api/documents/custom-forms/{doc_id}", tags=["Documents"])
def save_and_render_custom_document(
    doc_id: str,
    payload: UpdateCustomPlacementsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("APPLICANT", "ADMIN")),
):
    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Custom document not found")
    _ensure_applicant_owns_resource(doc.applicant_id, current_user)

    if payload.title:
        doc.title = payload.title
    placements_data = _to_native_json([p.model_dump() for p in payload.placements])
    doc.placements_json = placements_data

    orig_filename = Path(doc.original_image_path).name
    orig_disk_path = str(DOCS_DIR / orig_filename)

    img_url, pdf_url = render_completed_document(
        doc_id=doc.id,
        original_image_disk_path=orig_disk_path,
        placements=placements_data,
        applicant_name=current_user.full_name,
    )
    doc.completed_image_path = img_url
    doc.completed_pdf_path = pdf_url
    doc.status = "COMPLETED"

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="CUSTOM_DOCUMENT_COMPLETED",
            metadata_json=_to_native_json(
                {"document_id": doc.id, "fields_filled": len(placements_data)}
            ),
        )
    )
    db.commit()
    db.refresh(doc)
    return doc


# ==========================================================
# 6. LIVE SYSTEM ADMIN MANAGEMENT (TEMPLATES, USERS & KPIs)
# ==========================================================
@app.get("/api/admin/stats", tags=["Admin"])
def get_admin_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("OFFICER", "ADMIN")),
):
    return {
        "total_users": db.query(User).count(),
        "total_templates": db.query(FormTemplate).count(),
        "total_submissions": db.query(Submission).count(),
        "escalated_submissions": db.query(Submission).filter(Submission.status == "ESCALATED").count(),
        "approved_submissions": db.query(Submission).filter(Submission.status == "APPROVED").count(),
        "custom_documents": db.query(CustomDocument).count(),
        "audit_events": db.query(AuditLog).count(),
    }


@app.post("/api/admin/templates", response_model=FormTemplateOut, tags=["Admin"])
def create_form_template(
    payload: AdminTemplateCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("ADMIN")),
):
    tpl = FormTemplate(title_en=payload.title_en, title_ur=payload.title_ur, is_active=True)
    db.add(tpl)
    db.flush()

    for f in payload.fields:
        db.add(
            FormField(
                template_id=tpl.id,
                field_order=f.field_order,
                field_key=f.field_key,
                label_en=f.label_en,
                prompt_ur=f.prompt_ur,
                validation_regex=f.validation_regex,
                is_required=True,
            )
        )

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="ADMIN_TEMPLATE_CREATED",
            metadata_json={"title_en": payload.title_en, "field_count": len(payload.fields)},
        )
    )
    db.commit()
    db.refresh(tpl)
    return tpl


@app.delete("/api/admin/templates/{template_id}", tags=["Admin"])
def delete_form_template(
    template_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("ADMIN")),
):
    tpl = db.query(FormTemplate).filter(FormTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    tpl.is_active = False
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="ADMIN_TEMPLATE_ARCHIVED",
            metadata_json={"template_id": template_id, "title_en": tpl.title_en},
        )
    )
    db.commit()
    return {"status": "archived", "id": template_id}


@app.get("/api/admin/users", response_model=List[UserOut], tags=["Admin"])
def list_all_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("ADMIN")),
):
    return db.query(User).order_by(User.created_at.desc()).all()


@app.patch("/api/admin/users/{user_id}/role", response_model=UserOut, tags=["Admin"])
def update_user_role(
    user_id: str,
    payload: AdminRoleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("ADMIN")),
):
    if payload.role not in ("APPLICANT", "OFFICER", "ADMIN"):
        raise HTTPException(status_code=400, detail="Invalid role")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    old_role = user.role
    user.role = payload.role
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="ADMIN_USER_ROLE_CHANGED",
            metadata_json={"target_email": user.email, "from": old_role, "to": payload.role},
        )
    )
    db.commit()
    db.refresh(user)
    return user


# ==========================================================
# 7. QUICK URDU VOICE TRANSCRIPTION FOR UPLOADED PAPER FORMS
# ==========================================================
class SpeakTextRequest(BaseModel):
    text_ur: str


@app.post("/api/voice/speak", tags=["Voice"])
async def speak_urdu_prompt(
    payload: SpeakTextRequest,
    current_user: User = Depends(get_current_user),
):
    """Synthesizes Urdu prompt audio via edge-tts MP3."""
    audio_url = await synthesize_urdu_tts(payload.text_ur)
    return {"text_ur": payload.text_ur, "audio_url": audio_url}


@app.post("/api/voice/quick-transcribe", tags=["Voice"])
async def quick_transcribe_urdu(
    audio_file: UploadFile = File(...),
    field_label: str = Form(""),
    current_user: User = Depends(get_current_user),
):
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    ext = Path(audio_file.filename or "clip.webm").suffix or ".webm"
    saved_name = f"quick_{uuid.uuid4().hex[:8]}{ext}"
    disk_path = UPLOADS_DIR / saved_name
    disk_path.write_bytes(await audio_file.read())

    raw_transcript = transcribe_urdu_audio(str(disk_path))
    if not raw_transcript:
        msg_ur = "آواز سنائی نہیں دی، براہ کرم مائیک کے قریب دوبارہ بولیں"
        return {
            "raw_transcript": "",
            "english_value": "",
            "feedback_ur": msg_ur,
            "feedback_audio_url": await synthesize_urdu_tts(msg_ur),
        }

    low = field_label.lower()
    if "cnic" in low or "identity" in low:
        english_val = normalize_spoken_value("cnic_number", raw_transcript)
    elif "mobile" in low or "phone" in low:
        english_val = normalize_spoken_value("mobile_number", raw_transcript)
    elif "birth" in low or "date" in low:
        english_val = normalize_spoken_value("date_of_birth", raw_transcript)
    else:
        english_val = urdu_script_to_english(raw_transcript)

    readback_ur = f"آپ کا جواب {english_val} درج کر لیا گیا ہے"
    return {
        "raw_transcript": raw_transcript,
        "english_value": english_val,
        "feedback_ur": readback_ur,
        "feedback_audio_url": await synthesize_urdu_tts(readback_ur),
    }
@app.post("/api/auth/guest", response_model=TokenResponse, tags=["Auth"])
def create_guest_session(db: Session = Depends(get_db)):
    """Creates an isolated APPLICANT-only guest session without requiring sign-up."""
    guest_hex = uuid.uuid4().hex[:10]
    guest_user = User(
        full_name=f"Guest Citizen ({guest_hex[:4].upper()})",
        email=f"guest_{guest_hex}@guest.sadaform.pk",
        password_hash=hash_password(uuid.uuid4().hex),
        role="APPLICANT",
    )
    db.add(guest_user)
    db.flush()
    db.add(
        AuditLog(
            actor_id=guest_user.id,
            action="GUEST_CITIZEN_SESSION_STARTED",
            metadata_json={"email": guest_user.email},
        )
    )
    db.commit()
    db.refresh(guest_user)
    token = create_access_token(guest_user.id, guest_user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(guest_user))
