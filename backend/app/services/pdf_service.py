import hashlib
from datetime import datetime, timezone
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from ..models import Submission, AuditLog

PDF_DIR = Path("media") / "pdfs"
PDF_DIR.mkdir(parents=True, exist_ok=True)


def generate_official_pdf(db: Session, submission: Submission, actor_id: str) -> str:
    if submission.status not in ("SUBMITTED", "APPROVED"):
        raise ValueError(
            f"PDF export blocked: submission status is '{submission.status}'. Must be SUBMITTED or APPROVED."
        )

    PDF_DIR.mkdir(parents=True, exist_ok=True)
    output_file = PDF_DIR / f"SadaForm_{submission.id}.pdf"
    doc = SimpleDocTemplate(
        str(output_file),
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SadaTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "SadaSub",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )

    elements = [
        Paragraph("SADAFORM — OFFICIAL GOVERNANCE RECORD", title_style),
        Paragraph(
            f"Form: {submission.template.title_en} | Submission ID: {submission.id}",
            sub_style,
        ),
        Spacer(1, 4 * mm),
    ]

    # Build deterministic field table ordered by form field_order
    sorted_responses = sorted(submission.responses, key=lambda r: r.field.field_order)
    table_data = [["#", "Field Label", "Verified English Value", "Verification Status", "Attempts"]]

    canonical_lines = [submission.id, submission.status]
    for resp in sorted_responses:
        val = resp.normalized_value or "N/A"
        table_data.append(
            [
                str(resp.field.field_order),
                resp.field.label_en,
                val,
                resp.status,
                str(resp.attempt_count),
            ]
        )
        canonical_lines.append(f"{resp.field.field_key}={val}:{resp.status}")

    table = Table(table_data, colWidths=[10 * mm, 48 * mm, 56 * mm, 38 * mm, 20 * mm])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(table)
    elements.append(Spacer(1, 8 * mm))

    # Tamper-evident SHA-256 checksum
    sha256_digest = hashlib.sha256("|".join(canonical_lines).encode("utf-8")).hexdigest()
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    elements.append(Paragraph(f"<b>Overall Status:</b> {submission.status}", styles["Normal"]))
    elements.append(Paragraph(f"<b>Applicant:</b> {submission.applicant.full_name} ({submission.applicant.email})", styles["Normal"]))
    elements.append(Paragraph(f"<b>Generated At:</b> {generated_at}", styles["Normal"]))
    elements.append(Paragraph(f"<b>SHA-256 Integrity Digest:</b> {sha256_digest}", sub_style))

    doc.build(elements)

    relative_pdf_path = f"/media/pdfs/{output_file.name}"
    submission.pdf_path = relative_pdf_path
    db.add(
        AuditLog(
            submission_id=submission.id,
            actor_id=actor_id,
            action="PDF_GENERATED",
            metadata_json={"pdf_path": relative_pdf_path, "sha256": sha256_digest},
        )
    )
    db.commit()
    return relative_pdf_path
