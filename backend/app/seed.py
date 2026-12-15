from typing import Any
from .models import User, FormTemplate, FormField
from .auth import hash_password


def seed_initial_data(db: Any) -> None:
    if db.query(User).first():
        return  # Already seeded

    users = [
        User(
            full_name="Ali Raza (Applicant)",
            email="applicant@sadaform.pk",
            password_hash=hash_password("pass1234"),
            role="APPLICANT",
        ),
        User(
            full_name="Sara Khan (Review Officer)",
            email="officer@sadaform.pk",
            password_hash=hash_password("pass1234"),
            role="OFFICER",
        ),
        User(
            full_name="Owais Khan (System Admin)",
            email="admin@sadaform.pk",
            password_hash=hash_password("pass1234"),
            role="ADMIN",
        ),
    ]
    db.add_all(users)
    db.flush()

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
