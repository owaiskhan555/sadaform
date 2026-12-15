import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import main
from app.database import Base, get_db
from app.models import (
    CustomDocument,
    FieldResponse,
    FormField,
    FormTemplate,
    Submission,
    User,
)


@pytest.fixture
def api(tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path / 'test.db'}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    test_session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = test_session()

    applicant = User(
        full_name="Test Applicant",
        email="applicant@example.com",
        password_hash="unused",
        role="APPLICANT",
    )
    other_applicant = User(
        full_name="Other Applicant",
        email="other@example.com",
        password_hash="unused",
        role="APPLICANT",
    )
    template = FormTemplate(title_en="Test Form", title_ur="فارم")
    db.add_all([applicant, other_applicant, template])
    db.flush()
    field = FormField(
        template_id=template.id,
        field_order=1,
        field_key="full_name",
        label_en="Full Name",
        prompt_ur="نام",
        validation_regex=r"^[A-Za-z\s]{3,60}$",
    )
    db.add(field)
    db.flush()
    submission = Submission(
        template_id=template.id,
        applicant_id=other_applicant.id,
        status="DRAFT",
    )
    db.add(submission)
    db.flush()
    response = FieldResponse(
        submission_id=submission.id,
        field_id=field.id,
        normalized_value="Other Applicant",
        status="AWAITING_CONFIRMATION",
    )
    document = CustomDocument(
        applicant_id=other_applicant.id,
        original_image_path="/media/documents/not-created.png",
    )
    db.add_all([response, document])
    db.commit()

    def override_db():
        yield db

    def override_user():
        return applicant

    main.app.dependency_overrides[get_db] = override_db
    main.app.dependency_overrides[main.get_current_user] = override_user
    client = TestClient(main.app)

    yield {
        "client": client,
        "db": db,
        "applicant": applicant,
        "submission": submission,
        "field": field,
        "response": response,
        "document": document,
    }

    client.close()
    main.app.dependency_overrides.clear()
    db.close()
    engine.dispose()


def test_registration_rejects_privileged_role(api):
    response = api["client"].post(
        "/api/auth/register",
        json={
            "full_name": "New Applicant",
            "email": "new@example.com",
            "password": "password123",
            "role": "ADMIN",
        },
    )

    assert response.status_code == 422
    assert api["db"].query(User).filter_by(email="new@example.com").first() is None


def test_applicant_cannot_edit_another_users_submission(api):
    response = api["client"].post(
        f"/api/submissions/{api['submission'].id}/fields/{api['field'].id}/text",
        json={"spoken_or_typed_text": "Changed Name"},
    )

    assert response.status_code == 403
    assert api["response"].normalized_value == "Other Applicant"


def test_applicant_cannot_confirm_or_finalize_another_users_submission(api):
    confirm_response = api["client"].post(
        f"/api/submissions/{api['submission'].id}/fields/{api['field'].id}/confirm"
    )
    finalize_response = api["client"].post(
        f"/api/submissions/{api['submission'].id}/finalize"
    )

    assert confirm_response.status_code == 403
    assert finalize_response.status_code == 403
    assert api["response"].status == "AWAITING_CONFIRMATION"
    assert api["submission"].status == "DRAFT"


def test_applicant_cannot_ocr_or_complete_another_users_document(api):
    ocr_response = api["client"].post(
        f"/api/documents/ocr-autofill/{api['submission'].id}",
        files={"document_image": ("document.png", b"image", "image/png")},
    )
    document_response = api["client"].put(
        f"/api/documents/custom-forms/{api['document'].id}",
        json={
            "placements": [
                {
                    "id": "name",
                    "label": "Name",
                    "prompt_ur": "نام",
                    "x_pct": 0.1,
                    "y_pct": 0.1,
                    "value": "Changed Name",
                    "status": "CONFIRMED",
                }
            ]
        },
    )

    assert ocr_response.status_code == 403
    assert document_response.status_code == 403
    assert api["document"].status == "DRAFT"
