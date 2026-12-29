import sys
from pathlib import Path

# Add backend/ to Python path so 'app' imports cleanly
BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app
from app.seed import seed_initial_data
from app.services.validation_service import normalize_spoken_value

TEST_DB_URL = "sqlite:///./test_sadaform.db"
engine = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    seed_initial_data(db)
    db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    test_db_file = Path("test_sadaform.db")
    if test_db_file.exists():
        test_db_file.unlink()


client = TestClient(app)


def get_token(email: str, password: str = "pass1234") -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return res.json()["access_token"]


def test_urdu_digit_and_word_normalization():
    assert normalize_spoken_value("cnic_number", "۴۲۱۰۱ ۱۲۳۴۵۶۷ ۱") == "42101-1234567-1"
    assert normalize_spoken_value("mobile_number", "صفر تین صفر صفر ایک دو تین چار پانچ چھ سات") == "03001234567"
    assert normalize_spoken_value("full_name", "  owais   khan ") == "Owais Khan"


def test_rbac_blocks_applicant_from_officer_endpoints():
    applicant_token = get_token("applicant@sadaform.pk")
    headers = {"Authorization": f"Bearer {applicant_token}"}

    # Applicant must receive 403 Forbidden on audit logs & officer review
    res = client.get("/api/audit-logs", headers=headers)
    assert res.status_code == 403


def test_two_retry_escalation_and_officer_approval_pdf():
    applicant_token = get_token("applicant@sadaform.pk")
    app_headers = {"Authorization": f"Bearer {applicant_token}"}

    # 1. Fetch active template
    tpl_res = client.get("/api/templates", headers=app_headers)
    assert tpl_res.status_code == 200
    template = tpl_res.json()[0]
    fields = {f["field_key"]: f["id"] for f in template["fields"]}

    # 2. Start submission
    sub_res = client.post(
        "/api/submissions",
        data={"template_id": template["id"]},
        headers=app_headers,
    )
    assert sub_res.status_code == 200
    sub_id = sub_res.json()["id"]

    # 3. Confirm valid fields (full_name, mobile_number, date_of_birth)
    valid_inputs = {
        "full_name": "Owais Khan",
        "mobile_number": "03001234567",
        "date_of_birth": "2005-10-06",
    }
    for key, val in valid_inputs.items():
        r = client.post(
            f"/api/submissions/{sub_id}/fields/{fields[key]}/text",
            json={"spoken_or_typed_text": val},
            headers=app_headers,
        )
        assert r.status_code == 200
        assert r.json()["is_valid"] is True

        c = client.post(
            f"/api/submissions/{sub_id}/fields/{fields[key]}/confirm",
            headers=app_headers,
        )
        assert c.status_code == 200
        assert c.json()["status"] == "CONFIRMED"

    # 4. Trigger Two-Retry Escalation on CNIC
    cnic_id = fields["cnic_number"]
    attempt_1 = client.post(
        f"/api/submissions/{sub_id}/fields/{cnic_id}/text",
        json={"spoken_or_typed_text": "12345"},
        headers=app_headers,
    )
    assert attempt_1.json()["response"]["attempt_count"] == 1
    assert attempt_1.json()["response"]["status"] == "PENDING"

    attempt_2 = client.post(
        f"/api/submissions/{sub_id}/fields/{cnic_id}/text",
        json={"spoken_or_typed_text": "999"},
        headers=app_headers,
    )
    assert attempt_2.json()["response"]["attempt_count"] == 2
    assert attempt_2.json()["response"]["status"] == "ESCALATED"

    # 5. Finalize -> Submission moves to ESCALATED (no PDF yet)
    fin_res = client.post(f"/api/submissions/{sub_id}/finalize", headers=app_headers)
    assert fin_res.status_code == 200
    assert fin_res.json()["status"] == "ESCALATED"
    assert fin_res.json()["pdf_path"] is None

    # 6. Officer reviews, corrects CNIC, approves & generates SHA-256 PDF
    officer_token = get_token("officer@sadaform.pk", "PASS1234")
    off_headers = {"Authorization": f"Bearer {officer_token}"}

    rev_res = client.post(
        f"/api/submissions/{sub_id}/review",
        json={
            "decision": "APPROVED",
            "corrected_values": {cnic_id: "42101-1234567-1"},
            "notes": "Verified via audio playback.",
        },
        headers=off_headers,
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["status"] == "APPROVED"
    assert rev_res.json()["pdf_path"].startswith("/media/pdfs/SadaForm_")
