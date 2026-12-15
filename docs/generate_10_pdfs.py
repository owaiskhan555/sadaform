from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

OUT_DIR = Path(__file__).resolve().parent

styles = getSampleStyleSheet()
HEADER_STYLE = ParagraphStyle(
    "DocHeader",
    parent=styles["Heading1"],
    fontSize=15,
    textColor=colors.HexColor("#0f172a"),
    spaceAfter=4,
)
SUB_STYLE = ParagraphStyle(
    "DocSub",
    parent=styles["Normal"],
    fontSize=9,
    textColor=colors.HexColor("#475569"),
    spaceAfter=10,
)
H2_STYLE = ParagraphStyle(
    "SectionH2",
    parent=styles["Heading2"],
    fontSize=11,
    textColor=colors.HexColor("#1e293b"),
    spaceBefore=8,
    spaceAfter=4,
)
BODY_STYLE = ParagraphStyle(
    "BodyTextCustom",
    parent=styles["Normal"],
    fontSize=9.5,
    leading=14,
    textColor=colors.HexColor("#1e293b"),
    spaceAfter=6,
)
CODE_STYLE = ParagraphStyle(
    "CodeBlock",
    parent=styles["Code"],
    fontSize=8,
    leading=11,
    backColor=colors.HexColor("#f1f5f9"),
    borderPadding=6,
    textColor=colors.HexColor("#0f172a"),
    spaceAfter=8,
)


def make_table(data, col_widths):
    tbl = Table(data, colWidths=col_widths)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return tbl


def build_pdf(filename: str, section_title: str, elements: list):
    pdf_path = OUT_DIR / filename
    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
    )
    story = [
        Paragraph(f"SADAFORM — SOFTWARE REQUIREMENTS DOCUMENT", SUB_STYLE),
        Paragraph(section_title, HEADER_STYLE),
        Paragraph(
            "Project: Urdu Voice-Guided Form-Filling & English PDF Governance | Author: Owais Khan (BAI-25F-089)",
            SUB_STYLE,
        ),
        Spacer(1, 3 * mm),
        *elements,
    ]
    doc.build(story)
    print(f"Created: {pdf_path.name}")


# 1. Preface
build_pdf(
    "01_Preface.pdf",
    "1. Preface — Readership & Version History",
    [
        Paragraph("1.1 Document Purpose & Readership", H2_STYLE),
        Paragraph(
            "This Software Requirements Document defines the complete functional, architectural, "
            "and governance specifications for SadaForm. Intended readers include Software Engineering "
            "course instructors, viva evaluators, backend/frontend developers, and QA engineers.",
            BODY_STYLE,
        ),
        Paragraph("1.2 Version History", H2_STYLE),
        make_table(
            [
                ["Version", "Date", "Author", "Description"],
                ["0.1", "2026-11-30", "Owais Khan", "Initial Spec-Driven Development (SDD) baseline & 6-table schema."],
                ["1.0", "2026-12-13", "Owais Khan", "Final release aligned with FastAPI, Next.js App Router, and Pytest suite."],
            ],
            [20 * mm, 28 * mm, 35 * mm, 91 * mm],
        ),
    ],
)

# 2. Introduction
build_pdf(
    "02_Introduction.pdf",
    "2. Introduction — Need for the System",
    [
        Paragraph("2.1 Problem Statement", H2_STYLE),
        Paragraph(
            "Official administrative and municipal applications in Pakistan require structured English "
            "fields (such as 13-digit CNIC numbers, mobile numbers, and ISO dates). Urdu-speaking citizens "
            "frequently struggle with English web forms, leading to clerical errors, rejected forms, or "
            "reliance on third-party typists.",
            BODY_STYLE,
        ),
        Paragraph("2.2 Solution Overview", H2_STYLE),
        Paragraph(
            "SadaForm bridges this accessibility gap without sacrificing data integrity. Rather than "
            "using unconstrained generative AI that can hallucinate citizen records, SadaForm combines "
            "localized Urdu speech I/O (faster-whisper + edge-tts) with deterministic regular-expression "
            "validation, a two-retry escalation loop, role-based officer review, and SHA-256 verifiable "
            "English PDF generation.",
            BODY_STYLE,
        ),
    ],
)

# 3. Glossary
build_pdf(
    "03_Glossary.pdf",
    "3. Glossary — Technical Terms",
    [
        make_table(
            [
                ["Term", "Definition in SadaForm Context"],
                ["Applicant", "End-user completing forms via Urdu voice prompts and read-back confirmation."],
                ["Officer", "Authorized reviewer inspecting escalated fields, listening to audio clips, and approving PDFs."],
                ["Admin", "System administrator monitoring active validation schemas and immutable audit logs."],
                ["faster-whisper", "CTranslate2-accelerated Whisper model (base, int8) used for local Urdu speech-to-text."],
                ["Silero VAD", "Voice Activity Detection filter preventing silent audio from generating false transcripts."],
                ["edge-tts", "Neural Urdu Text-to-Speech engine (ur-PK-AsadNeural) for prompts and read-backs."],
                ["2-Retry Escalation", "State rule locking voice input after 2 regex failures and routing the field to an Officer."],
                ["RBAC", "Server-side Role-Based Access Control enforced via signed HS256 JWT tokens."],
            ],
            [42 * mm, 132 * mm],
        )
    ],
)

# 4. User Requirements Definition
build_pdf(
    "04_User_Requirements_Definition.pdf",
    "4. User Requirements Definition",
    [
        make_table(
            [
                ["ID", "Role", "User Requirement Statement"],
                ["UR-01", "Applicant", "Hear each form field question in clear Urdu audio before speaking."],
                ["UR-02", "Applicant", "Speak answers in Urdu and hear an Urdu audio read-back of the normalized English value."],
                ["UR-03", "Applicant", "Receive immediate Urdu error guidance on format mismatches and escalate after 2 failed attempts."],
                ["UR-04", "Officer", "View prioritized queues of ESCALATED submissions, play raw audio clips, and approve/reject records."],
                ["UR-05", "Applicant / Officer", "Download official English A4 PDFs stamped with a SHA-256 integrity digest."],
                ["UR-06", "Admin", "Inspect active form field regex rules and chronological audit_logs records."],
            ],
            [18 * mm, 34 * mm, 122 * mm],
        )
    ],
)

# 5. System Architecture
build_pdf(
    "05_System_Architecture.pdf",
    "5. System Architecture — High-Level Overview",
    [
        Paragraph("5.1 Three-Tier Decoupled Architecture", H2_STYLE),
        Paragraph(
            "SadaForm enforces strict separation of concerns across three independent tiers:",
            BODY_STYLE,
        ),
        make_table(
            [
                ["Tier", "Technology Stack", "Architectural Responsibilities"],
                ["Presentation Tier", "Next.js (App Router), TypeScript (strict), Tailwind CSS", "Role-isolated portals (/applicant, /officer, /admin), MediaRecorder audio capture, and audio playback."],
                ["Application Tier", "FastAPI, Python 3.11+, SQLAlchemy, Pydantic, ReportLab", "JWT/RBAC guards, Urdu digit/word normalizer, 2-retry state machine, faster-whisper STT, edge-tts, and PDF builder."],
                ["Persistence Tier", "SQLite / PostgreSQL (6 Tables) + Local Media Store", "Relational storage for users, templates, fields, submissions, responses, audit_logs, plus .webm/.mp3/.pdf artifacts."],
            ],
            [35 * mm, 55 * mm, 84 * mm],
        ),
    ],
)

# 6. System Requirements Specification
build_pdf(
    "06_System_Requirements_Specification.pdf",
    "6. System Requirements Specification",
    [
        Paragraph("6.1 Functional Requirements", H2_STYLE),
        make_table(
            [
                ["ID", "Specification"],
                ["FR-01", "Authenticate users via /api/auth/login and enforce require_role() guards returning HTTP 403 on unauthorized routes."],
                ["FR-02", "Synthesize and cache Urdu audio prompts (/media/tts/prompt_*.mp3) with graceful offline fallback."],
                ["FR-03", "Transcribe uploaded audio via faster-whisper (language='ur', vad_filter=True, compute_type='int8')."],
                ["FR-04", "Normalize Urdu digits/words into ASCII formats and validate against field regex (CNIC, Mobile, DOB, Name)."],
                ["FR-05", "Increment attempt_count on regex failure; transition field and submission to ESCALATED at attempt_count == 2."],
                ["FR-06", "Require explicit applicant confirmation (AWAITING_CONFIRMATION -> CONFIRMED) before finalizing."],
                ["FR-07", "Generate official English A4 PDF via ReportLab only when status is SUBMITTED or APPROVED."],
            ],
            [18 * mm, 156 * mm],
        ),
        Paragraph("6.2 Non-Functional Requirements", H2_STYLE),
        Paragraph(
            "• NFR-01 Determinism: Zero LLM involvement in data extraction or auto-correction.<br/>"
            "• NFR-02 Auditability: Every state transition writes an immutable record to audit_logs.<br/>"
            "• NFR-03 Tamper Evidence: Exported PDFs embed a canonical SHA-256 checksum.",
            BODY_STYLE,
        ),
    ],
)

# 7. System Models
build_pdf(
    "07_System_Models.pdf",
    "7. System Models — Objects & Data-Flow",
    [
        Paragraph("7.1 Field Validation & Two-Retry State Transitions", H2_STYLE),
        make_table(
            [
                ["Current State", "Trigger Event", "Next State", "System Action"],
                ["PENDING", "Valid voice/text input", "AWAITING_CONFIRMATION", "Synthesize Urdu read-back audio."],
                ["PENDING", "Invalid input (attempt < 2)", "PENDING", "Increment attempt_count; prompt retry in Urdu."],
                ["PENDING", "Invalid input (attempt == 2)", "ESCALATED", "Lock field voice input; flag submission ESCALATED."],
                ["AWAITING_CONFIRMATION", "Applicant clicks Confirm", "CONFIRMED", "Lock field value and advance wizard step."],
                ["ESCALATED", "Officer approves/corrects", "OFFICER_VERIFIED", "Record officer override and generate PDF."],
            ],
            [42 * mm, 44 * mm, 42 * mm, 46 * mm],
        ),
        Paragraph("7.2 Six-Table Relational Object Model", H2_STYLE),
        Paragraph(
            "• users (1) ---> (N) submissions<br/>"
            "• form_templates (1) ---> (N) form_fields<br/>"
            "• form_templates (1) ---> (N) submissions<br/>"
            "• submissions (1) ---> (N) field_responses<br/>"
            "• submissions (1) ---> (N) audit_logs",
            BODY_STYLE,
        ),
    ],
)

# 8. System Evolution
build_pdf(
    "08_System_Evolution.pdf",
    "8. System Evolution — Assumptions & Change",
    [
        Paragraph("8.1 Operational Assumptions", H2_STYLE),
        Paragraph(
            "• Client browsers support HTML5 MediaRecorder API with microphone permission granted.<br/>"
            "• External network access is available for edge-tts neural synthesis (with automatic text fallback if offline).",
            BODY_STYLE,
        ),
        Paragraph("8.2 Planned Evolution Roadmap", H2_STYLE),
        make_table(
            [
                ["Phase", "Planned Enhancement", "Engineering Impact"],
                ["v1.1", "Bundled Offline Piper Urdu ONNX Voices", "Eliminates reliance on external Microsoft Edge TTS WebSockets."],
                ["v1.2", "QR Code Verification on ReportLab PDFs", "Enables instant counter verification via mobile camera scan."],
                ["v2.0", "Regional Dialect Acoustic Fine-Tuning", "Improves recognition accuracy for Sindhi- and Punjabi-accented Urdu."],
            ],
            [20 * mm, 68 * mm, 86 * mm],
        ),
    ],
)

# 9. Appendices
build_pdf(
    "09_Appendices.pdf",
    "9. Appendices — Hardware & Database Schema",
    [
        Paragraph("9.1 Hardware & Runtime Environment", H2_STYLE),
        Paragraph(
            "• Workstation: Windows 10/11 x86_64, 8+ GB RAM, CPU-only inference (CTranslate2 int8).<br/>"
            "• Backend: Python 3.11+, FastAPI, Uvicorn, SQLAlchemy, faster-whisper, edge-tts, ReportLab, Pytest.<br/>"
            "• Frontend: Node.js 20+, Next.js App Router, TypeScript, Tailwind CSS, Lucide Icons.",
            BODY_STYLE,
        ),
        Paragraph("9.2 Core Database Tables Summary", H2_STYLE),
        make_table(
            [
                ["Table Name", "Primary Key", "Key Columns & Constraints"],
                ["users", "id (UUID)", "full_name, email (UNIQUE), password_hash, role (APPLICANT/OFFICER/ADMIN)"],
                ["form_templates", "id (UUID)", "title_en, title_ur, is_active"],
                ["form_fields", "id (UUID)", "template_id (FK), field_order, field_key, label_en, prompt_ur, validation_regex"],
                ["submissions", "id (UUID)", "template_id (FK), applicant_id (FK), status, pdf_path, created_at"],
                ["field_responses", "id (UUID)", "submission_id (FK), field_id (FK), raw_transcript, normalized_value, attempt_count, status"],
                ["audit_logs", "id (UUID)", "submission_id (FK), actor_id (FK), action, metadata_json, created_at"],
            ],
            [35 * mm, 28 * mm, 111 * mm],
        ),
    ],
)

# 10. Index
build_pdf(
    "10_Index.pdf",
    "10. Index — Diagrams, Endpoints & Verification Suite",
    [
        Paragraph("10.1 Implemented REST API Endpoints", H2_STYLE),
        make_table(
            [
                ["Method & Route", "Role Guard", "Function Purpose"],
                ["POST /api/auth/login", "Public", "Validates credentials and returns HS256 JWT token."],
                ["GET /api/templates", "Authenticated", "Lists active form templates and ordered field definitions."],
                ["GET /api/fields/{id}/prompt-audio", "Authenticated", "Generates/serves Urdu MP3 prompt via edge-tts."],
                ["POST /api/submissions", "APPLICANT / ADMIN", "Creates DRAFT submission and initializes PENDING field rows."],
                ["POST /api/submissions/{id}/fields/{fid}/voice", "APPLICANT / ADMIN", "Transcribes Urdu audio, normalizes, and runs 2-retry regex check."],
                ["POST /api/submissions/{id}/fields/{fid}/confirm", "APPLICANT / ADMIN", "Transitions field to CONFIRMED after read-back."],
                ["POST /api/submissions/{id}/finalize", "APPLICANT / ADMIN", "Finalizes submission to SUBMITTED (with PDF) or ESCALATED."],
                ["POST /api/submissions/{id}/review", "OFFICER / ADMIN", "Applies officer overrides, sets APPROVED/REJECTED, builds PDF."],
                ["GET /api/audit-logs", "OFFICER / ADMIN", "Returns latest 100 immutable governance events."],
            ],
            [64 * mm, 34 * mm, 76 * mm],
        ),
        Paragraph("10.2 Automated Verification Evidence (Pytest)", H2_STYLE),
        Paragraph(
            "• test_urdu_digit_and_word_normalization — PASSED<br/>"
            "• test_rbac_blocks_applicant_from_officer_endpoints — PASSED<br/>"
            "• test_two_retry_escalation_and_officer_approval_pdf — PASSED",
            BODY_STYLE,
        ),
    ],
)
