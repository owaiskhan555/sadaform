from typing import Any
from sqlalchemy import func
from .models import User, FormTemplate, FormField
from .auth import hash_password


def _upsert_user(db: Any, email: str, full_name: str, password: str, role: str) -> None:
    normalized_email = email.strip().lower()
    existing = db.query(User).filter(func.lower(User.email) == normalized_email).first()
    if existing:
        existing.email = normalized_email
        existing.full_name = full_name
        existing.password_hash = hash_password(password)
        existing.role = role
    else:
        db.add(
            User(
                full_name=full_name,
                email=normalized_email,
                password_hash=hash_password(password),
                role=role,
            )
        )


def seed_initial_data(db: Any) -> None:
    # Always ensure seeded staff accounts exist with current credentials and roles
    _upsert_user(
        db,
        email="admin@sadaform.pk",
        full_name="System Administrator",
        password="PASS1234",
        role="ADMIN",
    )
    _upsert_user(
        db,
        email="officer@sadaform.pk",
        full_name="Reviewing Officer",
        password="PASS1234",
        role="OFFICER",
    )

    if not db.query(User).filter(func.lower(User.email) == "applicant@sadaform.pk").first():
        db.add(
            User(
                full_name="Ali Raza (Applicant)",
                email="applicant@sadaform.pk",
                password_hash=hash_password("pass1234"),
                role="APPLICANT",
            )
        )
    db.flush()

    if db.query(FormTemplate).first():
        db.commit()
        return

    template = FormTemplate(
        title_en="Citizen Identity & Service Application",
        title_ur="شہری شناخت اور سروس درخواست فارم",
        is_active=True,
    )
    db.add(template)
    db.flush()

    fields = [
        FormField(
            template_id=template.id,
            field_order=1,
            field_key="full_name",
            label_en="Applicant Full Name",
            prompt_ur="براہ کرم اپنا پورا نام بتائیں",
            validation_regex=r"^[A-Za-z\s]{3,60}$",
            is_required=True,
        ),
        FormField(
            template_id=template.id,
            field_order=2,
            field_key="cnic_number",
            label_en="CNIC Number (XXXXX-XXXXXXX-X)",
            prompt_ur="براہ کرم اپنا تیرہ ہندسوں کا شناختی کارڈ نمبر بتائیں",
            validation_regex=r"^\d{5}-\d{7}-\d{1}$",
            is_required=True,
        ),
        FormField(
            template_id=template.id,
            field_order=3,
            field_key="mobile_number",
            label_en="Mobile Number (03XXXXXXXXX)",
            prompt_ur="براہ کرم اپنا گیارہ ہندسوں کا موبائل نمبر بتائیں",
            validation_regex=r"^03\d{9}$",
            is_required=True,
        ),
        FormField(
            template_id=template.id,
            field_order=4,
            field_key="date_of_birth",
            label_en="Date of Birth (YYYY-MM-DD)",
            prompt_ur="براہ کرم اپنی تاریخ پیدائش سال، مہینہ اور دن کے حساب سے بتائیں",
            validation_regex=r"^\d{4}-\d{2}-\d{2}$",
            is_required=True,
        ),
    ]
    db.add_all(fields)
    db.commit()
