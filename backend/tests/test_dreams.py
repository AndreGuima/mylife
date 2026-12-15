from fastapi.testclient import TestClient
from models.habit import Habit
from models.user import User


def test_create_list_and_toggle_milestone(client: TestClient):
    habit_res = client.post("/habits", json={"title": "Treinar corrida"})
    assert habit_res.status_code == 200
    habit_id = habit_res.json()["id"]

    payload = {
        "title": "Correr meia maratona",
        "description": "Meta esportiva de 2026",
        "smart": {
            "targetDate": "2026-12-01",
        },
        "linkedHabitIds": [habit_id],
        "milestones": [
            {"title": "Fechar 10km", "targetDate": "2026-05-01"},
            {"title": "Fechar 15km", "targetDate": "2026-08-01"},
        ],
    }
    create_res = client.post("/dreams", json=payload)
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["title"] == payload["title"]
    assert created["linkedHabitIds"] == [habit_id]
    assert len(created["milestones"]) == 2

    list_res = client.get("/dreams")
    assert list_res.status_code == 200
    dreams = list_res.json()
    assert len(dreams) == 1

    dream_id = created["id"]
    milestone_id = created["milestones"][0]["id"]
    toggle_res = client.post(f"/dreams/{dream_id}/milestones/{milestone_id}/toggle")
    assert toggle_res.status_code == 200
    assert toggle_res.json()["completedAt"] is not None

    update_res = client.patch(
        f"/dreams/{dream_id}",
        json={
            "title": "Correr meia maratona sub 2h",
            "description": "Meta atualizada",
            "smart": {
                "targetDate": "2026-11-10",
            },
            "linkedHabitIds": [habit_id],
            "milestones": [
                {
                    "title": "Longao de 18km",
                    "targetDate": "2026-09-01",
                    "completedAt": toggle_res.json()["completedAt"],
                }
            ],
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["title"] == "Correr meia maratona sub 2h"
    assert len(updated["milestones"]) == 1
    assert updated["milestones"][0]["completedAt"] is not None


def test_cannot_link_other_user_habit(client: TestClient, db_session):
    other_user = User(
        id=2,
        username="other",
        email="other@example.com",
        password_hash="hash",
        role="user",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other_user)
    db_session.flush()

    foreign_habit = Habit(user_id=other_user.id, title="Hábito de outro usuário")
    db_session.add(foreign_habit)
    db_session.commit()

    res = client.post(
        "/dreams",
        json={
            "title": "Sonho inválido",
            "linkedHabitIds": [foreign_habit.id],
            "milestones": [],
        },
    )
    assert res.status_code == 400


def test_dream_details_returns_financial_remaining_value(client: TestClient):
    create_res = client.post(
        "/dreams",
        json={
            "title": "Reserva de emergencia",
            "smart": {
                "financialTargetValue": "2000.00",
            },
            "milestones": [
                {
                    "title": "Juntar R$ 2.000",
                    "financialTargetValue": "2000.00",
                }
            ],
        },
    )
    assert create_res.status_code == 201
    dream_id = create_res.json()["id"]

    account_res = client.post(
        "/bank-accounts",
        json={
            "name": "Caixinha da reserva",
            "objective_dream_id": dream_id,
            "total_value": "1500.00",
        },
    )
    assert account_res.status_code == 201

    detail_res = client.get(f"/dreams/{dream_id}")
    assert detail_res.status_code == 200
    smart = detail_res.json()["smart"]
    assert smart["financialTargetValue"] == "2000.00"
    assert smart["financialCurrentValue"] == "1500.00"
    assert smart["financialRemainingValue"] == "500.00"
    assert smart["financialProgressPercent"] == "75.00"


def test_update_milestone_current_value_updates_progress(client: TestClient):
    create_res = client.post(
        "/dreams",
        json={
            "title": "Viagem",
            "milestones": [{"title": "Reserva", "financialTargetValue": "1000.00"}],
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    dream_id = created["id"]
    milestone_id = created["milestones"][0]["id"]

    update_res = client.patch(
        f"/dreams/{dream_id}/milestones/{milestone_id}",
        json={"financialCurrentValue": "250.00"},
    )

    assert update_res.status_code == 200
    assert update_res.json()["financialCurrentValue"] == "250.00"
    assert update_res.json()["progressPercent"] == "25.00"

    detail_res = client.get(f"/dreams/{dream_id}")
    assert detail_res.json()["milestones"][0]["financialCurrentValue"] == "250.00"


def _create_account(client: TestClient, name: str, total: str, dream_id=None):
    payload = {"name": name, "total_value": total}
    if dream_id is not None:
        payload["objective_dream_id"] = dream_id
    res = client.post("/bank-accounts", json=payload)
    assert res.status_code == 201
    return res.json()


def test_link_accounts_updates_milestones_automatically(client: TestClient):
    reserva = _create_account(client, "Reserva", "1000.00")
    corretora = _create_account(client, "Corretora", "500.00")
    assert reserva["objective_dream_id"] is None

    create_res = client.post(
        "/dreams",
        json={
            "title": "Casa própria",
            "smart": {"financialTargetValue": "10000.00"},
            "linkedBankAccountIds": [reserva["id"], corretora["id"]],
            "milestones": [
                {"title": "Entrada", "financialTargetValue": "3000.00"},
                {"title": "Total", "financialTargetValue": "10000.00"},
            ],
        },
    )
    assert create_res.status_code == 201
    dream = create_res.json()
    dream_id = dream["id"]
    assert {a["id"] for a in dream["linkedBankAccounts"]} == {
        reserva["id"],
        corretora["id"],
    }
    assert dream["smart"]["financialCurrentValue"] == "1500.00"
    assert [m["financialCurrentValue"] for m in dream["milestones"]] == [
        "1500.00",
        "1500.00",
    ]
    assert [m["progressPercent"] for m in dream["milestones"]] == ["50.00", "15.00"]

    # Saldo da conta muda -> marcos acompanham
    client.patch(f"/bank-accounts/{reserva['id']}", json={"total_value": "2500.00"})
    detail = client.get(f"/dreams/{dream_id}").json()
    assert detail["milestones"][0]["financialCurrentValue"] == "3000.00"
    assert detail["milestones"][0]["progressPercent"] == "100.00"

    # Valor manual é bloqueado enquanto houver contas vinculadas
    manual_res = client.patch(
        f"/dreams/{dream_id}/milestones/{detail['milestones'][0]['id']}",
        json={"financialCurrentValue": "10.00"},
    )
    assert manual_res.status_code == 400

    # Desvincular uma conta recalcula o valor
    update_res = client.patch(
        f"/dreams/{dream_id}", json={"linkedBankAccountIds": [corretora["id"]]}
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert [a["id"] for a in updated["linkedBankAccounts"]] == [corretora["id"]]
    assert updated["milestones"][1]["financialCurrentValue"] == "500.00"

    account = next(
        a for a in client.get("/bank-accounts").json() if a["id"] == reserva["id"]
    )
    assert account["objective_dream_id"] is None
    assert account["objective_dream_title"] is None


def test_linking_account_moves_it_from_other_dream(client: TestClient):
    first = client.post("/dreams", json={"title": "Viagem"}).json()
    account = _create_account(client, "Poupança", "800.00", first["id"])
    second = client.post(
        "/dreams",
        json={
            "title": "Carro",
            "linkedBankAccountIds": [account["id"]],
            "milestones": [{"title": "Metade", "financialTargetValue": "1600.00"}],
        },
    ).json()

    assert second["milestones"][0]["progressPercent"] == "50.00"
    first_detail = client.get(f"/dreams/{first['id']}").json()
    assert first_detail["linkedBankAccounts"] == []
    assert first_detail["smart"]["financialCurrentValue"] == "0"


def test_cannot_link_other_user_account(client: TestClient, db_session):
    from models.bank_account import BankAccount

    other_user = User(
        id=2,
        username="other",
        email="other@example.com",
        password_hash="hash",
        role="user",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other_user)
    db_session.flush()
    foreign_account = BankAccount(
        user_id=other_user.id, name="Conta alheia", total_value=100
    )
    db_session.add(foreign_account)
    db_session.commit()

    res = client.post(
        "/dreams",
        json={"title": "Sonho", "linkedBankAccountIds": [foreign_account.id]},
    )
    assert res.status_code == 400


def test_delete_dream_unlinks_accounts(client: TestClient):
    dream = client.post("/dreams", json={"title": "Temporário"}).json()
    account = _create_account(client, "Conta", "100.00", dream["id"])

    assert client.delete(f"/dreams/{dream['id']}").status_code == 204
    listed = client.get("/bank-accounts").json()
    assert listed[0]["id"] == account["id"]
    assert listed[0]["objective_dream_id"] is None


def test_account_update_with_null_objective_unlinks(client: TestClient):
    dream = client.post("/dreams", json={"title": "Objetivo"}).json()
    account = _create_account(client, "Conta", "100.00", dream["id"])

    res = client.patch(
        f"/bank-accounts/{account['id']}",
        json={"name": "Conta", "objective_dream_id": None},
    )
    assert res.status_code == 200
    assert res.json()["objective_dream_id"] is None

    # omitir o campo mantém o vínculo atual
    client.patch(
        f"/bank-accounts/{account['id']}", json={"objective_dream_id": dream["id"]}
    )
    res = client.patch(f"/bank-accounts/{account['id']}", json={"name": "Outra"})
    assert res.json()["objective_dream_id"] == dream["id"]
