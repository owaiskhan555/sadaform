import re
from sqlalchemy.orm import Session
from ..models import FieldResponse, FormField, Submission, AuditLog

URDU_DIGIT_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

URDU_WORD_TO_DIGIT = {
    "صفر": "0", "زیرو": "0", "zero": "0",
    "ایک": "1", "ون": "1", "one": "1",
    "دو": "2", "ٹو": "2", "two": "2",
    "تین": "3", "تھری": "3", "three": "3",
    "چار": "4", "فور": "4", "four": "4",
    "پانچ": "5", "فائیو": "5", "five": "5",
    "چھ": "6", "چھے": "6", "سکس": "6", "six": "6",
    "سات": "7", "سیون": "7", "seven": "7",
    "آٹھ": "8", "ایٹ": "8", "eight": "8",
    "نو": "9", "نائن": "9", "nine": "9",
}


def normalize_spoken_value(field_key: str, raw_text: str) -> str:
    text = raw_text.strip().translate(URDU_DIGIT_MAP)

    # Replace spoken digit words token-by-token
    tokens = re.split(r"[\s,\-]+", text)
    mapped_tokens = [URDU_WORD_TO_DIGIT.get(tok.lower(), tok) for tok in tokens if tok]

    if field_key == "cnic_number":
        digits = re.sub(r"\D", "", "".join(mapped_tokens))
        if len(digits) == 13:
            return f"{digits[:5]}-{digits[5:12]}-{digits[12]}"
        return digits

    if field_key == "mobile_number":
        digits = re.sub(r"\D", "", "".join(mapped_tokens))
        if digits.startswith("92") and len(digits) == 12:
            digits = "0" + digits[2:]
        return digits

    if field_key == "date_of_birth":
        digits = re.sub(r"\D", "", "".join(mapped_tokens))
        if len(digits) == 8:
            return f"{digits[:4]}-{digits[4:6]}-{digits[6:8]}"
        return "-".join(mapped_tokens)

    if field_key == "full_name":
        cleaned = re.sub(r"[^A-Za-z\s]", "", text)
        return " ".join(word.capitalize() for word in cleaned.split())

    return " ".join(mapped_tokens)


def evaluate_field_attempt(
    db: Session,
    submission: Submission,
    field: FormField,
    response: FieldResponse,
    raw_transcript: str,
    actor_id: str,
    audio_path: str | None = None,
) -> tuple[FieldResponse, bool, str]:
    """
    Runs deterministic normalization + regex validation and enforces the 2-retry escalation rule.
    Returns: (updated_response, is_valid, feedback_ur)
    """
    if response.status in ("CONFIRMED", "ESCALATED", "OFFICER_VERIFIED"):
        return response, response.status == "CONFIRMED", "یہ خانہ پہلے ہی لاک ہو چکا ہے۔"

    normalized = normalize_spoken_value(field.field_key, raw_transcript)
    response.raw_transcript = raw_transcript
    response.normalized_value = normalized
    if audio_path:
        response.audio_path = audio_path

    is_valid = bool(re.match(field.validation_regex, normalized))

    if is_valid:
        response.status = "AWAITING_CONFIRMATION"
        feedback_ur = f"آپ نے {normalized} بتایا ہے۔ تصدیق کے لیے کنفرم دبائیں۔"
        action = "FIELD_VALIDATED_AWAITING_CONFIRM"
    else:
        response.attempt_count += 1
        if response.attempt_count >= 2:
            response.status = "ESCALATED"
            submission.status = "ESCALATED"
            feedback_ur = "دو ناکام کوششوں کے بعد یہ خانہ آفیسر کی تصدیق کے لیے بھیج دیا گیا ہے۔"
            action = "FIELD_ESCALATED_MAX_RETRIES"
        else:
            response.status = "PENDING"
            feedback_ur = "اندراج درست فارمیٹ میں نہیں ہے۔ براہ کرم دوبارہ واضح آواز میں بولیں۔"
            action = "FIELD_VALIDATION_FAILED_RETRY"

    db.add(
        AuditLog(
            submission_id=submission.id,
            actor_id=actor_id,
            action=action,
            metadata_json={
                "field_key": field.field_key,
                "raw_transcript": raw_transcript,
                "normalized_value": normalized,
                "attempt_count": response.attempt_count,
                "status": response.status,
            },
        )
    )
    db.commit()
    db.refresh(response)
    return response, is_valid, feedback_ur
