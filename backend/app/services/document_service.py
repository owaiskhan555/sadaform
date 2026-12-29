import hashlib
import importlib
import re
from datetime import datetime, timezone
from pathlib import Path
from reportlab.lib.pagesizes import A4  # type: ignore[reportMissingModuleSource]
from reportlab.pdfgen import canvas  # type: ignore[reportMissingModuleSource]

try:
    import numpy as np
except ImportError:
    np = None

# Import Pillow modules dynamically to avoid unresolved static PIL imports.
Image = importlib.import_module("PIL.Image")
ImageDraw = importlib.import_module("PIL.ImageDraw")
ImageFont = importlib.import_module("PIL.ImageFont")

from .validation_service import URDU_DIGIT_MAP

DOCS_DIR = Path("media") / "documents"
DOCS_DIR.mkdir(parents=True, exist_ok=True)


def _to_native_json(obj):
    """Recursively converts NumPy scalars/arrays and containers into pure Python JSON types."""
    if np is not None:
        if isinstance(obj, np.floating):
            return float(obj)
        if isinstance(obj, np.integer):
            return int(obj)
        if isinstance(obj, np.bool_):
            return bool(obj)
        if isinstance(obj, np.ndarray):
            return _to_native_json(obj.tolist())
    if obj is None or isinstance(obj, (bool, str, int, float)):
        return obj
    if isinstance(obj, dict):
        return {str(k): _to_native_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_to_native_json(v) for v in obj]
    if hasattr(obj, "tolist"):
        return _to_native_json(obj.tolist())
    if hasattr(obj, "item"):
        return _to_native_json(obj.item())
    return obj


# Optional ONNX OCR engine (loads if installed)
_ocr_engine = None
try:
    _RapidOCROnnx = importlib.import_module("rapidocr_onnxruntime").RapidOCR
    _ocr_engine = _RapidOCROnnx()
except Exception:
    try:
        _RapidOCRNew = importlib.import_module("rapidocr").RapidOCR

        _new_engine = _RapidOCRNew()

        def _ocr_engine(image_path: str):
            out = _new_engine(image_path)
            if isinstance(out, tuple):
                return out
            if getattr(out, "boxes", None) is not None and getattr(out, "txts", None) is not None:
                scores = (
                    out.scores
                    if getattr(out, "scores", None) is not None
                    else [1.0] * len(out.txts)
                )
                return [
                    [_to_native_json(b), str(t), float(s)]
                    for b, t, s in zip(out.boxes, out.txts, scores)
                ], None
            return None, None
    except Exception:
        _ocr_engine = None



def extract_fields_from_image(image_path: str) -> dict:
    """
    Extracts text from an uploaded ID card / document image via OCR
    and maps recognized patterns into SadaForm schema fields.
    """
    raw_lines: list[str] = []

    if _ocr_engine is not None:
        try:
            ocr_out = _ocr_engine(image_path)
            result = ocr_out[0] if isinstance(ocr_out, tuple) else ocr_out
            if result:
                raw_lines = [
                    str(item[1]).strip() for item in result if len(item) > 1 and str(item[1]).strip()
                ]
        except Exception as exc:
            print(f"[OCR Extract Error] {exc}")
            raw_lines = []

    full_text = "\n".join(raw_lines).translate(URDU_DIGIT_MAP)
    extracted: dict[str, str] = {}

    # 1. Extract 13-digit CNIC (formatted or unformatted)
    cnic_match = re.search(r"\b(\d{5})[-\s]?(\d{7})[-\s]?(\d{1})\b", full_text)
    if cnic_match:
        extracted["cnic_number"] = f"{cnic_match.group(1)}-{cnic_match.group(2)}-{cnic_match.group(3)}"

    # 2. Extract Pakistani mobile number
    phone_match = re.search(r"\b(?:\+92|92|0)(3\d{2})[-\s]?(\d{7})\b", full_text)
    if phone_match:
        extracted["mobile_number"] = f"0{phone_match.group(1)}{phone_match.group(2)}"

    # 3. Extract Date of Birth (YYYY-MM-DD or DD/MM/YYYY or DD.MM.YYYY)
    iso_date = re.search(r"\b(19\d{2}|20\d{2})[-/.](\d{2})[-/.](\d{2})\b", full_text)
    dmy_date = re.search(r"\b(\d{2})[-/.](\d{2})[-/.](19\d{2}|20\d{2})\b", full_text)
    if iso_date:
        extracted["date_of_birth"] = f"{iso_date.group(1)}-{iso_date.group(2)}-{iso_date.group(3)}"
    elif dmy_date:
        extracted["date_of_birth"] = f"{dmy_date.group(3)}-{dmy_date.group(2)}-{dmy_date.group(1)}"

    # 4. Extract Name heuristic (line after "Name" or longest alphabetic line)
    for idx, line in enumerate(raw_lines):
        if "name" in line.lower() and idx + 1 < len(raw_lines):
            candidate = re.sub(r"[^A-Za-z\s]", "", raw_lines[idx + 1]).strip()
            if len(candidate) >= 3:
                extracted["full_name"] = " ".join(w.capitalize() for w in candidate.split())
                break

    if "full_name" not in extracted:
        for line in raw_lines:
            cleaned = re.sub(r"[^A-Za-z\s]", "", line).strip()
            words = cleaned.split()
            if 2 <= len(words) <= 4 and all(len(w) >= 2 for w in words):
                if not any(
                    kw in cleaned.lower()
                    for kw in ("pakistan", "identity", "card", "republic", "islamic", "father", "date", "birth")
                ):
                    extracted["full_name"] = " ".join(w.capitalize() for w in words)
                    break

    return _to_native_json({
        "ocr_available": bool(_ocr_engine is not None),
        "raw_lines": raw_lines,
        "extracted_fields": extracted,
    })


def render_completed_document(
    doc_id: str,
    original_image_disk_path: str,
    placements: list[dict],
    applicant_name: str,
) -> tuple[str, str]:
    """
    Draws confirmed English text values onto the uploaded document image at normalized
    (x_pct, y_pct) coordinates and exports both a completed PNG and a SHA-256 stamped PDF.
    """
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(original_image_disk_path).convert("RGB")
    width, height = int(img.size[0]), int(img.size[1])
    draw = ImageDraw.Draw(img)

    # Scale font dynamically based on image width
    font_size = int(max(18, int(float(width) * 0.024)))
    try:
        font = ImageFont.truetype("arial.ttf", font_size)
        badge_font = ImageFont.truetype("arial.ttf", int(max(12, int(float(width) * 0.014))))
    except Exception:
        font = ImageFont.load_default()
        badge_font = font

    canonical_records = [doc_id, applicant_name]

    for item in placements:
        val = (item.get("value") or "").strip()
        if not val:
            continue
        x = int(float(item.get("x_pct", 0.5)) * width)
        y = int(float(item.get("y_pct", 0.5)) * height)

        bbox = draw.textbbox((x, y), val, font=font)
        pad = 6
        # Subtle high-contrast backing pill so text is readable over scanned paper lines
        draw.rectangle(
            [bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad],
            fill=(240, 253, 244),
            outline=(16, 185, 129),
            width=2,
        )
        draw.text((x, y), val, fill=(15, 23, 42), font=font)
        canonical_records.append(f"{item.get('label', 'field')}={val}")

    # Stamp verification footer on bottom-right of image
    digest = hashlib.sha256("|".join(canonical_records).encode("utf-8")).hexdigest()[:16]
    stamp_text = f"SadaForm Verified | ID: {doc_id[:8]} | SHA256: {digest}"
    draw.rectangle([10, height - 36, width - 10, height - 8], fill=(15, 23, 42))
    draw.text((20, height - 30), stamp_text, fill=(52, 211, 153), font=badge_font)

    out_png_name = f"completed_{doc_id}.png"
    out_png_path = DOCS_DIR / out_png_name
    img.save(str(out_png_path), format="PNG")

    # Also wrap completed image into a clean A4 PDF
    out_pdf_name = f"completed_{doc_id}.pdf"
    out_pdf_path = DOCS_DIR / out_pdf_name
    c = canvas.Canvas(str(out_pdf_path), pagesize=A4)
    a4_w, a4_h = A4
    margin = 28
    avail_w = a4_w - 2 * margin
    avail_h = a4_h - 90

    scale = min(avail_w / width, avail_h / height)
    draw_w = width * scale
    draw_h = height * scale
    x_offset = (a4_w - draw_w) / 2
    y_offset = (a4_h - draw_h) / 2 + 15

    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin, a4_h - 32, f"SADAFORM — COMPLETED PHYSICAL DOCUMENT ({doc_id[:8]})")
    c.setFont("Helvetica", 8.5)
    c.drawString(
        margin,
        a4_h - 46,
        f"Applicant: {applicant_name} | Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | Integrity: {digest}",
    )
    c.drawImage(str(out_png_path), x_offset, y_offset, width=draw_w, height=draw_h)
    c.showPage()
    c.save()

    return f"/media/documents/{out_png_name}", f"/media/documents/{out_pdf_name}"

def _label_to_urdu_prompt(label: str) -> str:
    low = label.lower()
    if "name" in low:
        return "براہ کرم اپنا پورا نام بتائیں"
    if "cnic" in low or "identity" in low or "card" in low:
        return "براہ کرم اپنا تیرہ ہندسوں کا شناختی کارڈ نمبر بتائیں"
    if "mobile" in low or "phone" in low or "contact" in low:
        return "براہ کرم اپنا موبائل فون نمبر بتائیں"
    if "birth" in low or "dob" in low or "date" in low:
        return "براہ کرم اپنی تاریخ پیدائش بتائیں"
    if "city" in low or "district" in low or "address" in low:
        return "براہ کرم اپنے شہر یا علاقے کا نام بتائیں"
    if "purpose" in low or "reason" in low:
        return "براہ کرم درخواست دینے کا مقصد بتائیں"
    return f"براہ کرم {label} کی تفصیل بتائیں"


def detect_form_fields_from_image(image_path: str) -> list[dict]:
    """
    Uses OCR bounding boxes to automatically find every field label on an uploaded
    paper form and place the answer marker inside the input box right below it.
    """
    detected: list[dict] = []

    if _ocr_engine is not None:
        try:
            img = Image.open(image_path)
            w, h = float(img.size[0]), float(img.size[1])
            ocr_out = _ocr_engine(image_path)
            result = ocr_out[0] if isinstance(ocr_out, tuple) else ocr_out
            if result:
                for idx, item in enumerate(result):
                    box, text = item[0], item[1]
                    _score = float(item[2]) if len(item) > 2 and item[2] is not None else 1.0
                    clean = str(text).strip()
                    # Match numbered labels or field prompts ending with ':'
                    if ":" in clean or re.match(r"^\d+[\.\)]\s*[A-Za-z]", clean):
                        if any(skip in clean.lower() for skip in ("form sf", "signature", "stamp")):
                            continue
                        x1 = float(box[0][0])
                        y4 = float(box[2][1])
                        x_pct = round(float(min(0.85, max(0.08, (x1 + 18.0) / w))), 3)
                        y_pct = round(float(min(0.90, max(0.12, (y4 + 34.0) / h))), 3)
                        detected.append(
                            {
                                "id": f"auto_{int(idx) + 1}",
                                "label": clean.rstrip(":"),
                                "prompt_ur": _label_to_urdu_prompt(clean),
                                "x_pct": x_pct,
                                "y_pct": y_pct,
                                "value": "",
                                "status": "PENDING",
                            }
                        )
        except Exception as exc:
            print(f"[OCR Detect Fields Error] {exc}")
            detected = []

    if detected:
        return _to_native_json(detected)

    # Fallback layout aligned with standard 6-field application forms
    fallback_specs = [
        ("Applicant Full Name", "براہ کرم اپنا پورا نام بتائیں", 0.265),
        ("National Identity Card (CNIC)", "براہ کرم اپنا شناختی کارڈ نمبر بتائیں", 0.375),
        ("Mobile Phone Number", "براہ کرم اپنا موبائل فون نمبر بتائیں", 0.485),
        ("Date of Birth", "براہ کرم اپنی تاریخ پیدائش بتائیں", 0.595),
        ("Residential City", "براہ کرم اپنے شہر کا نام بتائیں", 0.705),
        ("Purpose of Application", "براہ کرم درخواست کا مقصد بتائیں", 0.815),
    ]
    return [
        {
            "id": f"f_{i + 1}",
            "label": lbl,
            "prompt_ur": ur,
            "x_pct": 0.11,
            "y_pct": y_pos,
            "value": "",
            "status": "PENDING",
        }
        for i, (lbl, ur, y_pos) in enumerate(fallback_specs)
    ]
