from datetime import date
from decimal import Decimal

from fastapi.testclient import TestClient
from models.investment_contribution import InvestmentContribution
from models.user import User


def _create(client: TestClient, **overrides):
    payload = {
        "description": "Aporte mensal",
        "planned_date": "2026-01-31",
        "planned_value": "1000.00",
        **overrides,
    }
    return client.post("/investment-contributions", json=payload)


def test_create_list_update_delete(client: TestClient):
    res = _create(client, description="  13º salário  ", notes="  bônus ")
    assert res.status_code == 201
    [created] = res.json()
    assert created["description"] == "13º salário"
    assert created["notes"] == "bônus"
    assert created["status"] == "planned"
    assert created["realized_date"] is None

    update = client.patch(
        f"/investment-contributions/{created['id']}",
        json={"planned_value": "1500.00", "planned_date": "2026-02-10"},
    )
    assert update.status_code == 200
    assert float(update.json()["planned_value"]) == 1500.0
    assert update.json()["planned_date"] == "2026-02-10"

    assert [item["id"] for item in client.get("/investment-contributions").json()] == [
        created["id"]
    ]

    assert (
        client.delete(f"/investment-contributions/{created['id']}").status_code == 204
    )
    assert client.get("/investment-contributions").json() == []


def test_monthly_series_clamps_end_of_month(client: TestClient):
    res = _create(client, repeat_months=3)
    assert res.status_code == 201
    dates = [item["planned_date"] for item in res.json()]
    assert dates == ["2026-01-31", "2026-02-28", "2026-03-31"]

    listed = client.get("/investment-contributions").json()
    assert [item["planned_date"] for item in listed] == dates


def test_complete_and_reopen(client: TestClient):
    [item] = _create(client).json()

    done = client.post(
        f"/investment-contributions/{item['id']}/complete",
        json={"realized_date": "2026-02-02", "realized_value": "1200.00"},
    )
    assert done.status_code == 200
    body = done.json()
    assert body["status"] == "done"
    assert body["realized_date"] == "2026-02-02"
    assert float(body["realized_value"]) == 1200.0

    reopened = client.patch(
        f"/investment-contributions/{item['id']}", json={"status": "planned"}
    )
    assert reopened.status_code == 200
    assert reopened.json()["realized_date"] is None
    assert reopened.json()["realized_value"] is None


def test_complete_defaults_to_planned_value_and_skip(client: TestClient):
    [first, second] = _create(client, repeat_months=2).json()

    done = client.post(
        f"/investment-contributions/{first['id']}/complete",
        json={"realized_date": "2026-01-30"},
    )
    assert float(done.json()["realized_value"]) == 1000.0

    skipped = client.patch(
        f"/investment-contributions/{second['id']}", json={"status": "skipped"}
    )
    assert skipped.json()["status"] == "skipped"
    assert skipped.json()["realized_value"] is None


def test_validations(client: TestClient):
    assert _create(client, planned_value="0").status_code == 422
    assert _create(client, repeat_months=0).status_code == 422
    assert _create(client, repeat_months=121).status_code == 422
    assert _create(client, description="   ").status_code == 400

    [item] = _create(client).json()
    assert (
        client.patch(
            f"/investment-contributions/{item['id']}", json={"status": "foo"}
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/investment-contributions/{item['id']}", json={"planned_date": None}
        ).status_code
        == 400
    )
    assert client.patch("/investment-contributions/9999", json={}).status_code == 404


def test_cannot_touch_other_user_contribution(client: TestClient, db_session):
    other_user = User(
        id=2,
        username="other",
        email="other@example.com",
        password_hash="hashed",
        role="user",
        is_verified=True,
        is_active=True,
    )
    db_session.add(other_user)
    db_session.flush()
    foreign = InvestmentContribution(
        user_id=other_user.id,
        description="Aporte alheio",
        planned_date=date(2026, 1, 10),
        planned_value=Decimal("500.00"),
        status="planned",
    )
    db_session.add(foreign)
    db_session.commit()

    assert client.get("/investment-contributions").json() == []
    assert client.delete(f"/investment-contributions/{foreign.id}").status_code == 404
    assert (
        client.post(
            f"/investment-contributions/{foreign.id}/complete",
            json={"realized_date": "2026-01-10"},
        ).status_code
        == 404
    )


def test_reallocation_flag(client: TestClient):
    [regular] = _create(client).json()
    assert regular["is_reallocation"] is False

    res = _create(
        client, description="Caixinha → IPCA+", is_reallocation=True, repeat_months=2
    )
    assert res.status_code == 201
    assert [item["is_reallocation"] for item in res.json()] == [True, True]

    update = client.patch(
        f"/investment-contributions/{regular['id']}", json={"is_reallocation": True}
    )
    assert update.status_code == 200
    assert update.json()["is_reallocation"] is True

    assert (
        client.patch(
            f"/investment-contributions/{regular['id']}", json={"is_reallocation": None}
        ).status_code
        == 400
    )
