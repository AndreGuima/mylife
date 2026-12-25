from datetime import date
from decimal import Decimal

import database as app_db
import pytest
from core.templates import render_template
from fastapi.testclient import TestClient
from models.bank_account import BankAccount
from services.crossover_point_summary import (
    build_crossover_email_context,
    calculate_crossover_point,
)
from services.upcoming_commitment_summary import build_next_commitment_email_context

TODAY = date(2026, 12, 24)  # quinta-feira

# Mesmos valores padrão da tela Ponto de Virada.
CROSSOVER_INPUTS = {
    "currentAge": 34,
    "retirementAge": 60,
    "monthlySpending": 4000,
    "otherMonthlyIncome": 0,
    "withdrawalRate": 5,
    "withdrawalTax": 5,
    "realReturn": 7.5,
    "currentInvested": 60000,
    "investedSource": "manual",
    "selectedAccountIds": [],
}


def _with_session(fn):
    session = app_db.SessionLocal()
    try:
        return fn(session)
    finally:
        session.close()


def _save_crossover(client: TestClient, **overrides):
    res = client.put(
        "/preferences/crossover_point",
        json={"preferences": {**CROSSOVER_INPUTS, **overrides}},
    )
    assert res.status_code == 200


# ============================================================
# 🎯 Ponto de virada
# ============================================================


def test_calculate_crossover_point_matches_frontend_formula():
    result = calculate_crossover_point(CROSSOVER_INPUTS)

    # 4000 * 12 / 0.95 / 0.05 = 1.010.526,32 trazido 26 anos a 7,5% a.a.
    required = 4000 * 12 / 0.95 / 0.05
    expected_point = required / 1.075**26
    assert result["crossover_point"] == pytest.approx(expected_point)
    assert result["progress"] == pytest.approx(60000 / expected_point)
    assert result["remaining_to_crossover"] == pytest.approx(expected_point - 60000)
    assert result["monthly_contribution"] > 0


def test_calculate_crossover_point_rejects_invalid_inputs():
    assert calculate_crossover_point({**CROSSOVER_INPUTS, "withdrawalRate": 0}) is None
    assert calculate_crossover_point({**CROSSOVER_INPUTS, "retirementAge": 20}) is None


def test_crossover_context_empty_without_saved_inputs(client: TestClient):
    assert _with_session(lambda db: build_crossover_email_context(db, 1)) == {}


def test_crossover_context_manual_value(client: TestClient):
    _save_crossover(client)

    context = _with_session(lambda db: build_crossover_email_context(db, 1))

    crossover = context["crossover"]
    expected = calculate_crossover_point(CROSSOVER_INPUTS)
    assert crossover["progress_label"] == (
        f"{expected['progress'] * 100:.1f}".replace(".", ",") + "%"
    )
    assert crossover["remaining_label"].startswith("R$ ")
    assert not crossover["remaining_label"].endswith(",00")
    assert crossover["reached"] is False


def test_crossover_context_sums_selected_accounts(client: TestClient):
    def add_accounts(db):
        db.add_all(
            [
                BankAccount(user_id=1, name="Selecionada", total_value=Decimal("1e7")),
                BankAccount(user_id=1, name="Ignorada", total_value=Decimal("5")),
            ]
        )
        db.commit()
        return db.query(BankAccount).filter_by(name="Selecionada").one().id

    selected_id = _with_session(add_accounts)
    _save_crossover(
        client,
        investedSource="accounts",
        currentInvested=0,
        selectedAccountIds=[f"bank-{selected_id}"],
    )

    crossover = _with_session(lambda db: build_crossover_email_context(db, 1))[
        "crossover"
    ]

    assert crossover["reached"] is True
    assert crossover["progress_bar_percent"] == 100
    assert crossover["remaining_label"] == "R$ 0"


# ============================================================
# 📅 Próximo compromisso
# ============================================================


def _create_category(client: TestClient, name: str = "Casa") -> int:
    res = client.post("/expense-categories", json={"name": name})
    assert res.status_code == 201
    return res.json()["id"]


def _create_recurring(client: TestClient, category_id: int, **overrides) -> int:
    payload = {
        "description": "Condominio",
        "value": "528.18",
        "expense_category_id": category_id,
        "due_day": 10,
        "start_date": "2026-01-01",
        **overrides,
    }
    res = client.post("/recurring-expenses", json=payload)
    assert res.status_code == 201
    return res.json()["id"]


def _next(today: date = TODAY):
    return _with_session(
        lambda db: build_next_commitment_email_context(db, 1, today)
    ).get("next_commitment")


def test_next_commitment_empty(client: TestClient):
    assert _next() is None


def test_next_commitment_picks_earliest_future_item(client: TestClient):
    category_id = _create_category(client)
    # Vencimento de 10/12 já passou (atrasado não entra): próximo é 10/01.
    _create_recurring(client, category_id)
    _create_recurring(
        client, category_id, description="Escola", value="748.45", due_day=15
    )
    res = client.post(
        "/investment-contributions",
        json={
            "description": "Aporte fora da janela",
            "planned_date": "2027-02-10",
            "planned_value": "1000.00",
        },
    )
    assert res.status_code == 201

    commitment = _next()

    assert commitment["description"] == "Condominio"
    assert commitment["date_label"] == "dom., 10/01"
    assert commitment["relative_label"] == "Em 17 dias"
    assert commitment["type_label"] == "Despesa Recorrente"
    assert commitment["detail"] == "Casa"
    assert commitment["value_label"] == "R$ 528,18"


def test_next_commitment_contribution_before_recurring(client: TestClient):
    category_id = _create_category(client)
    _create_recurring(client, category_id)
    res = client.post(
        "/investment-contributions",
        json={
            "description": "Aporte mensal",
            "planned_date": "2026-12-25",
            "planned_value": "13840.00",
        },
    )
    assert res.status_code == 201

    commitment = _next()

    assert commitment["description"] == "Aporte mensal"
    assert commitment["relative_label"] == "Amanhã"
    assert commitment["type_label"] == "Aporte"
    assert commitment["is_recurring"] is False


# ============================================================
# 📨 Template + envio manual
# ============================================================


def test_template_renders_new_sections():
    html = render_template(
        "emails/daily_quote.html",
        {
            "text": "Teste",
            "author": "Autor",
            "crossover": {
                "progress_label": "84,1%",
                "progress_bar_percent": 84,
                "remaining_label": "R$ 125.409",
                "monthly_contribution_label": "R$ 1.244",
                "reached": False,
            },
            "next_commitment": {
                "date_label": "dom., 10/01",
                "relative_label": "Em 17 dias",
                "description": "Condominio",
                "detail": "Casa",
                "type_label": "Despesa Recorrente",
                "is_recurring": True,
                "value_label": "R$ 528,18",
            },
        },
    )

    assert "Ponto de virada" in html
    assert "84,1%" in html
    assert "R$ 125.409" in html
    assert "R$ 1.244" in html
    assert "Próximo compromisso" in html
    assert "Condominio" in html
    assert "R$ 528,18" in html


def test_send_daily_digest_now(client: TestClient, monkeypatch):
    sent = []
    monkeypatch.setattr(
        "services.daily_quote_email.send_html_email",
        lambda to, subject, html: sent.append((to, subject, html)),
    )
    res = client.post("/quotes", json={"text": "Frase do dia", "author": "Eu"})
    assert res.status_code == 201

    res = client.post("/preferences/daily-digest/send")

    assert res.status_code == 202
    assert len(sent) == 1
    assert "Frase do dia" in sent[0][2]


def test_send_daily_digest_now_without_quote(client: TestClient, monkeypatch):
    monkeypatch.setattr(
        "services.daily_quote_email.send_html_email",
        lambda to, subject, html: pytest.fail("não deveria enviar"),
    )

    res = client.post("/preferences/daily-digest/send")

    assert res.status_code == 400
