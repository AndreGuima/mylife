from fastapi.testclient import TestClient
from models.user import User


def _create_category(client: TestClient, name: str = "Moradia") -> int:
    res = client.post("/expense-categories", json={"name": name})
    assert res.status_code == 201
    return res.json()["id"]


def test_recurring_expenses_crud(client: TestClient):
    category_id = _create_category(client)

    create_res = client.post(
        "/recurring-expenses",
        json={
            "description": "  Condomínio  ",
            "value": "850.00",
            "expense_category_id": category_id,
            "due_day": 10,
            "start_date": "2026-01-01",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["description"] == "Condomínio"
    assert float(created["value"]) == 850.0
    assert created["expense_category_name"] == "Moradia"
    assert created["due_day"] == 10
    assert created["is_active"] is True

    list_res = client.get("/recurring-expenses")
    assert list_res.status_code == 200
    assert [item["id"] for item in list_res.json()] == [created["id"]]

    update_res = client.patch(
        f"/recurring-expenses/{created['id']}",
        json={"value": "900.50", "is_active": False, "due_day": None},
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert float(updated["value"]) == 900.5
    assert updated["is_active"] is False
    assert updated["due_day"] is None
    assert updated["description"] == "Condomínio"

    delete_res = client.delete(f"/recurring-expenses/{created['id']}")
    assert delete_res.status_code == 204
    assert client.get("/recurring-expenses").json() == []


def test_recurring_expense_validations(client: TestClient):
    category_id = _create_category(client)
    base = {
        "description": "Internet",
        "value": "100.00",
        "expense_category_id": category_id,
        "start_date": "2026-01-01",
    }

    assert (
        client.post("/recurring-expenses", json={**base, "value": "0"}).status_code
        == 422
    )
    assert (
        client.post("/recurring-expenses", json={**base, "due_day": 32}).status_code
        == 422
    )
    assert (
        client.post(
            "/recurring-expenses", json={**base, "description": "   "}
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/recurring-expenses", json={**base, "expense_category_id": 9999}
        ).status_code
        == 400
    )

    created = client.post("/recurring-expenses", json=base).json()
    assert (
        client.patch(
            f"/recurring-expenses/{created['id']}", json={"value": None}
        ).status_code
        == 400
    )


def test_cannot_delete_category_used_by_recurring_expense(client: TestClient):
    category_id = _create_category(client)
    client.post(
        "/recurring-expenses",
        json={
            "description": "Condomínio",
            "value": "850.00",
            "expense_category_id": category_id,
            "start_date": "2026-01-01",
        },
    )

    res = client.delete(f"/expense-categories/{category_id}")
    assert res.status_code == 400
    assert "recorrentes" in res.json()["detail"]


def test_cannot_access_recurring_expense_from_other_user(
    client: TestClient, db_session
):
    other_user = User(
        id=2,
        username="other",
        email="other-recurring@example.com",
        password_hash="hash",
        role="user",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other_user)
    db_session.flush()

    from datetime import date

    from models.expense_category import ExpenseCategory
    from models.recurring_expense import RecurringExpense

    foreign_category = ExpenseCategory(id=500, user_id=other_user.id, name="Outro")
    db_session.add(foreign_category)
    db_session.flush()
    foreign_item = RecurringExpense(
        id=500,
        user_id=other_user.id,
        description="Aluguel de outro",
        value=1000,
        expense_category_id=foreign_category.id,
        start_date=date(2026, 1, 1),
        is_active=True,
    )
    db_session.add(foreign_item)
    db_session.commit()

    assert client.get("/recurring-expenses").json() == []
    assert (
        client.patch(
            f"/recurring-expenses/{foreign_item.id}", json={"value": "1.00"}
        ).status_code
        == 404
    )
    assert client.delete(f"/recurring-expenses/{foreign_item.id}").status_code == 404
    assert (
        client.post(
            "/recurring-expenses",
            json={
                "description": "x",
                "value": "1.00",
                "expense_category_id": foreign_category.id,
                "start_date": "2026-01-01",
            },
        ).status_code
        == 400
    )


def _create_account(client: TestClient, *, allow_payments: bool = True) -> int:
    dream_res = client.post("/dreams", json={"title": "Reserva", "milestones": []})
    assert dream_res.status_code == 201
    res = client.post(
        "/bank-accounts",
        json={
            "name": "Conta Principal",
            "objective_dream_id": dream_res.json()["id"],
            "total_value": "1000.00",
            "allow_payments": allow_payments,
        },
    )
    assert res.status_code == 201
    return res.json()["id"]


def _account_total(client: TestClient, account_id: int) -> str:
    accounts = client.get("/bank-accounts").json()
    return next(a for a in accounts if a["id"] == account_id)["total_value"]


def _create_recurring(client: TestClient, category_id: int) -> dict:
    res = client.post(
        "/recurring-expenses",
        json={
            "description": "Condomínio",
            "value": "300.00",
            "expense_category_id": category_id,
            "due_day": 10,
            "start_date": "2026-01-01",
        },
    )
    assert res.status_code == 201
    return res.json()


def test_launch_recurring_expense_debits_selected_account(client: TestClient):
    category_id = _create_category(client)
    account_id = _create_account(client)
    item = _create_recurring(client, category_id)

    res = client.post(
        f"/recurring-expenses/{item['id']}/launch",
        json={"bank_account_id": account_id, "launch_date": "2026-03-10"},
    )
    assert res.status_code == 201
    expense = res.json()
    assert expense["payment_method"] == "debit"
    assert expense["bank_account_id"] == account_id
    assert expense["recurring_expense_id"] == item["id"]
    assert expense["description"] == "Condomínio"
    assert expense["expense_category_id"] == category_id
    assert float(expense["value"]) == 300.0
    assert _account_total(client, account_id) == "700.00"

    listed = client.get("/recurring-expenses").json()
    assert listed[0]["launched_months"] == ["2026-03"]

    duplicate = client.post(
        f"/recurring-expenses/{item['id']}/launch",
        json={"bank_account_id": account_id, "launch_date": "2026-03-25"},
    )
    assert duplicate.status_code == 400
    assert _account_total(client, account_id) == "700.00"

    other_value = client.post(
        f"/recurring-expenses/{item['id']}/launch",
        json={
            "bank_account_id": account_id,
            "launch_date": "2026-04-10",
            "value": "320.50",
        },
    )
    assert other_value.status_code == 201
    assert float(other_value.json()["value"]) == 320.5
    assert _account_total(client, account_id) == "379.50"
    listed = client.get("/recurring-expenses").json()
    assert listed[0]["launched_months"] == ["2026-03", "2026-04"]

    # Removing the real expense reverts the balance and frees the month.
    assert client.delete(f"/expenses/{expense['id']}").status_code == 204
    assert _account_total(client, account_id) == "679.50"
    listed = client.get("/recurring-expenses").json()
    assert listed[0]["launched_months"] == ["2026-04"]


def test_launch_recurring_expense_rejects_invalid_account(client: TestClient):
    category_id = _create_category(client)
    blocked_account_id = _create_account(client, allow_payments=False)
    item = _create_recurring(client, category_id)

    blocked = client.post(
        f"/recurring-expenses/{item['id']}/launch",
        json={"bank_account_id": blocked_account_id, "launch_date": "2026-03-10"},
    )
    assert blocked.status_code == 400
    assert _account_total(client, blocked_account_id) == "1000.00"

    missing = client.post(
        f"/recurring-expenses/{item['id']}/launch",
        json={"bank_account_id": 9999, "launch_date": "2026-03-10"},
    )
    assert missing.status_code == 400

    not_found = client.post(
        "/recurring-expenses/9999/launch",
        json={"bank_account_id": blocked_account_id, "launch_date": "2026-03-10"},
    )
    assert not_found.status_code == 404
    assert client.get("/recurring-expenses").json()[0]["launched_months"] == []
