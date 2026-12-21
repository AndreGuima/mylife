from datetime import date
from decimal import Decimal

from fastapi.testclient import TestClient
from services.credit_card_cycle import (
    build_planned_anchors,
    compute_cycle,
    compute_due_date,
    map_day_to_cycle,
    planned_value_at,
)


# ---------------------------------------------------------------------------
# Pure cycle math
# ---------------------------------------------------------------------------
def test_compute_cycle_before_and_after_due_day():
    assert compute_cycle(10, date(2026, 11, 5)) == (
        date(2026, 10, 11),
        date(2026, 11, 10),
    )
    assert compute_cycle(10, date(2026, 11, 10)) == (
        date(2026, 10, 11),
        date(2026, 11, 10),
    )
    assert compute_cycle(10, date(2026, 11, 11)) == (
        date(2026, 11, 11),
        date(2026, 12, 10),
    )


def test_compute_cycle_crosses_year_and_clamps_short_months():
    assert compute_cycle(5, date(2026, 12, 20)) == (
        date(2026, 12, 6),
        date(2027, 1, 5),
    )
    # Due day 31: February has no 31st, so it is clamped to the 28th.
    assert compute_cycle(31, date(2027, 2, 10)) == (
        date(2027, 2, 1),
        date(2027, 2, 28),
    )
    assert compute_cycle(31, date(2027, 3, 1)) == (
        date(2027, 3, 1),
        date(2027, 3, 31),
    )


def test_map_day_to_cycle_prefers_exact_dates():
    start, end = date(2027, 1, 29), date(2027, 2, 28)
    assert map_day_to_cycle(29, start, end) == date(2027, 1, 29)
    assert map_day_to_cycle(28, start, end) == date(2027, 2, 28)
    assert map_day_to_cycle(5, start, end) == date(2027, 2, 5)


def test_planned_curve_interpolates_and_stays_flat():
    start, end = date(2026, 10, 11), date(2026, 11, 10)
    anchors = build_planned_anchors(
        [(20, Decimal("1000")), (5, Decimal("2000"))], start, end
    )
    # Day 20 falls in October, day 5 in November -> ordered by cycle date.
    assert anchors == [
        (date(2026, 10, 20), Decimal("1000")),
        (date(2026, 11, 5), Decimal("2000")),
    ]
    assert planned_value_at(anchors, start, date(2026, 10, 20)) == Decimal("1000.00")
    # Halfway (day 5 of 10) between start-1 and the first anchor.
    assert planned_value_at(anchors, start, date(2026, 10, 15)) == Decimal("500.00")
    assert planned_value_at(anchors, start, date(2026, 11, 8)) == Decimal("2000.00")
    assert planned_value_at([], start, date(2026, 11, 8)) is None


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------
def _create_card(client: TestClient, name: str = "Nubank") -> int:
    res = client.post("/credit-cards", json={"name": name})
    assert res.status_code == 201
    return res.json()["id"]


def _create_category(client: TestClient) -> int:
    res = client.post("/expense-categories", json={"name": "Mercado"})
    assert res.status_code == 201
    return res.json()["id"]


def _create_credit_expense(
    client: TestClient, card_id: int, category_id: int, value: str, launch: str
):
    res = client.post(
        "/expenses",
        json={
            "value": value,
            "description": "Compra",
            "expense_category_id": category_id,
            "payment_method": "credit",
            "bank_account_id": None,
            "credit_card_id": card_id,
            "launch_date": launch,
        },
    )
    assert res.status_code == 201


def test_settings_default_and_replace(client: TestClient):
    card_id = _create_card(client)

    res = client.get(f"/credit-cards/{card_id}/settings")
    assert res.status_code == 200
    assert res.json() == {
        "credit_card_id": card_id,
        "due_day": None,
        "closing_day": None,
        "limits": [],
    }

    res = client.put(
        f"/credit-cards/{card_id}/settings",
        json={
            "due_day": 10,
            "limits": [
                {"day_of_month": 25, "limit_amount": "1500.00"},
                {"day_of_month": 15, "limit_amount": "800"},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["due_day"] == 10
    assert [
        (item["day_of_month"], Decimal(item["limit_amount"])) for item in body["limits"]
    ] == [(15, Decimal("800")), (25, Decimal("1500"))]

    # Replacing keeps a reused day without tripping the unique key.
    res = client.put(
        f"/credit-cards/{card_id}/settings",
        json={"due_day": 12, "limits": [{"day_of_month": 15, "limit_amount": "900"}]},
    )
    assert res.status_code == 200
    assert len(res.json()["limits"]) == 1
    assert Decimal(res.json()["limits"][0]["limit_amount"]) == Decimal("900")

    listed = client.get("/credit-cards").json()
    assert listed[0]["due_day"] == 12


def test_settings_validation(client: TestClient):
    card_id = _create_card(client)
    duplicate = client.put(
        f"/credit-cards/{card_id}/settings",
        json={
            "due_day": 10,
            "limits": [
                {"day_of_month": 5, "limit_amount": "1"},
                {"day_of_month": 5, "limit_amount": "2"},
            ],
        },
    )
    assert duplicate.status_code == 422

    for bad in (
        {"due_day": 0, "limits": []},
        {"due_day": 32, "limits": []},
        {"due_day": 10, "limits": [{"day_of_month": 32, "limit_amount": "1"}]},
        {"due_day": 10, "limits": [{"day_of_month": 3, "limit_amount": "-1"}]},
    ):
        assert (
            client.put(f"/credit-cards/{card_id}/settings", json=bad).status_code == 422
        )

    assert client.get("/credit-cards/9999/settings").status_code == 404


def test_cycle_dashboard_requires_due_day(client: TestClient):
    card_id = _create_card(client)
    res = client.get(f"/credit-cards/{card_id}/cycle-dashboard")
    assert res.status_code == 400


def test_cycle_dashboard_planned_vs_actual(client: TestClient):
    card_id = _create_card(client)
    other_card_id = _create_card(client, "Itau")
    category_id = _create_category(client)

    client.put(
        f"/credit-cards/{card_id}/settings",
        json={
            "due_day": 10,
            "limits": [
                {"day_of_month": 20, "limit_amount": "1000"},
                {"day_of_month": 5, "limit_amount": "2000"},
            ],
        },
    )

    _create_credit_expense(client, card_id, category_id, "100.00", "2026-10-10")  # prev
    _create_credit_expense(client, card_id, category_id, "300.00", "2026-10-11")
    _create_credit_expense(client, card_id, category_id, "200.00", "2026-10-11")
    _create_credit_expense(client, card_id, category_id, "50.50", "2026-11-03")
    _create_credit_expense(client, card_id, category_id, "999.00", "2026-11-11")  # next
    _create_credit_expense(client, other_card_id, category_id, "777.00", "2026-10-15")

    res = client.get(
        f"/credit-cards/{card_id}/cycle-dashboard",
        params={"reference_date": "2026-10-15"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["cycle_start"] == "2026-10-11"
    assert body["cycle_end"] == "2026-11-10"
    assert len(body["points"]) == 31
    assert Decimal(body["total_actual"]) == Decimal("550.50")
    assert Decimal(body["total_planned"]) == Decimal("2000.00")
    assert Decimal(body["planned_to_date"]) == Decimal("500.00")

    first = body["points"][0]
    assert first["date"] == "2026-10-11"
    assert Decimal(first["daily_spent"]) == Decimal("500.00")
    assert Decimal(first["actual_cumulative"]) == Decimal("500.00")

    thresholds = [p["date"] for p in body["points"] if p["is_threshold"]]
    assert thresholds == ["2026-10-20", "2026-11-05"]


def test_deleting_card_removes_limits(client: TestClient, db_session):
    from models.credit_card_spending_limit import CreditCardSpendingLimit

    card_id = _create_card(client)
    client.put(
        f"/credit-cards/{card_id}/settings",
        json={"due_day": 10, "limits": [{"day_of_month": 5, "limit_amount": "10"}]},
    )
    assert client.delete(f"/credit-cards/{card_id}").status_code == 204
    assert db_session.query(CreditCardSpendingLimit).count() == 0


def test_compute_due_date_after_closing():
    # Due day after closing day -> same month.
    assert compute_due_date(date(2026, 11, 15), 23) == date(2026, 11, 23)
    # Due day before/equal closing day -> next month.
    assert compute_due_date(date(2026, 11, 25), 5) == date(2026, 12, 5)
    assert compute_due_date(date(2026, 11, 15), 15) == date(2026, 12, 15)
    assert compute_due_date(date(2027, 1, 31), 30) == date(2027, 2, 28)


def test_cycle_dashboard_uses_closing_day(client: TestClient):
    """Closing 15 / due 23: purchases 16/10..15/11 belong to the 23/11 bill."""
    card_id = _create_card(client)
    category_id = _create_category(client)
    res = client.put(
        f"/credit-cards/{card_id}/settings",
        json={"due_day": 23, "closing_day": 15, "limits": []},
    )
    assert res.status_code == 200
    assert res.json()["closing_day"] == 15
    assert client.get("/credit-cards").json()[0]["closing_day"] == 15

    _create_credit_expense(client, card_id, category_id, "10.00", "2026-10-15")
    _create_credit_expense(client, card_id, category_id, "100.00", "2026-10-16")
    _create_credit_expense(client, card_id, category_id, "200.00", "2026-10-20")
    _create_credit_expense(client, card_id, category_id, "300.00", "2026-11-15")
    _create_credit_expense(client, card_id, category_id, "999.00", "2026-11-16")

    body = client.get(
        f"/credit-cards/{card_id}/cycle-dashboard",
        params={"reference_date": "2026-11-14"},
    ).json()
    assert body["cycle_start"] == "2026-10-16"
    assert body["cycle_end"] == "2026-11-15"
    assert body["due_date"] == "2026-11-23"
    assert Decimal(body["total_actual"]) == Decimal("600.00")
    assert body["previous_reference_date"] == "2026-10-15"
    assert body["next_reference_date"] == "2026-11-16"

    # Navigating to the next cycle.
    nxt = client.get(
        f"/credit-cards/{card_id}/cycle-dashboard",
        params={"reference_date": body["next_reference_date"]},
    ).json()
    assert nxt["cycle_start"] == "2026-11-16"
    assert nxt["cycle_end"] == "2026-12-15"
    assert nxt["due_date"] == "2026-12-23"
    assert Decimal(nxt["total_actual"]) == Decimal("999.00")


def test_cycle_dashboard_falls_back_to_due_day(client: TestClient):
    card_id = _create_card(client)
    client.put(
        f"/credit-cards/{card_id}/settings",
        json={"due_day": 10, "closing_day": None, "limits": []},
    )
    body = client.get(
        f"/credit-cards/{card_id}/cycle-dashboard",
        params={"reference_date": "2026-11-05"},
    ).json()
    assert body["cycle_end"] == "2026-11-10"
    assert body["due_date"] == "2026-11-10"


def test_settings_rejects_invalid_closing_day(client: TestClient):
    card_id = _create_card(client)
    for bad in (0, 32):
        res = client.put(
            f"/credit-cards/{card_id}/settings",
            json={"due_day": 10, "closing_day": bad, "limits": []},
        )
        assert res.status_code == 422


def test_installment_launch_dates_without_cycle_keeps_day_and_clamps():
    from services.credit_card_cycle import installment_launch_dates

    assert installment_launch_dates(date(2026, 12, 31), 3) == [
        date(2026, 12, 31),
        date(2027, 1, 31),
        date(2027, 2, 28),
    ]


def test_installment_launch_dates_one_per_cycle():
    from services.credit_card_cycle import compute_cycle, installment_launch_dates

    for closing_day in (1, 5, 15, 28, 30, 31):
        for start in (date(2027, 1, 1), date(2027, 1, 29), date(2027, 1, 31)):
            dates = installment_launch_dates(start, 12, closing_day)
            cycle_ends = [compute_cycle(closing_day, d)[1] for d in dates]
            assert len(set(cycle_ends)) == 12, (closing_day, start, dates)
            assert cycle_ends == sorted(cycle_ends)


def test_cycle_expenses_match_dashboard_total(client: TestClient):
    card_id = _create_card(client)
    other_card_id = _create_card(client, "Itau")
    category_id = _create_category(client)
    client.put(f"/credit-cards/{card_id}/settings", json={"due_day": 10})

    _create_credit_expense(client, card_id, category_id, "100.00", "2026-10-10")  # prev
    _create_credit_expense(client, card_id, category_id, "200.00", "2026-10-11")
    _create_credit_expense(client, card_id, category_id, "300.00", "2026-10-11")
    _create_credit_expense(client, card_id, category_id, "50.50", "2026-11-03")
    _create_credit_expense(client, card_id, category_id, "999.00", "2026-11-11")  # next
    _create_credit_expense(client, other_card_id, category_id, "777.00", "2026-10-15")

    params = {"reference_date": "2026-10-15"}
    dashboard = client.get(
        f"/credit-cards/{card_id}/cycle-dashboard", params=params
    ).json()
    res = client.get(f"/credit-cards/{card_id}/cycle-expenses", params=params)
    assert res.status_code == 200
    body = res.json()

    assert body["cycle_start"] == "2026-10-11"
    assert body["cycle_end"] == "2026-11-10"
    assert Decimal(body["total"]) == Decimal(dashboard["total_actual"])
    assert [(item["launch_date"], item["value"]) for item in body["items"]] == [
        ("2026-10-11", "200.00"),
        ("2026-10-11", "300.00"),
        ("2026-11-03", "50.50"),
    ]
    assert body["items"][0]["expense_category_name"] == "Mercado"
    assert body["items"][0]["description"] == "Compra"


def test_cycle_expenses_requires_boundary_day_and_ownership(client: TestClient):
    card_id = _create_card(client)
    assert client.get(f"/credit-cards/{card_id}/cycle-expenses").status_code == 400
    assert client.get("/credit-cards/9999/cycle-expenses").status_code == 404


def test_invoice_cycle_for_month_uses_due_date(client: TestClient):
    card_id = _create_card(client)
    client.put(
        f"/credit-cards/{card_id}/settings", json={"closing_day": 15, "due_day": 23}
    )

    res = client.get(
        f"/credit-cards/{card_id}/invoice-cycle", params={"year": 2026, "month": 12}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["cycle_start"] == "2026-11-16"
    assert body["cycle_end"] == "2026-12-15"
    assert body["due_date"] == "2026-12-23"

    # Vencimento no mês seguinte ao fechamento (fecha 28, vence 5).
    client.put(
        f"/credit-cards/{card_id}/settings", json={"closing_day": 28, "due_day": 5}
    )
    body = client.get(
        f"/credit-cards/{card_id}/invoice-cycle", params={"year": 2027, "month": 1}
    ).json()
    assert (body["cycle_start"], body["cycle_end"], body["due_date"]) == (
        "2026-11-29",
        "2026-12-28",
        "2027-01-05",
    )


def test_invoice_cycle_without_due_day_uses_closing_month(client: TestClient):
    card_id = _create_card(client)
    client.put(f"/credit-cards/{card_id}/settings", json={"closing_day": 10})
    body = client.get(
        f"/credit-cards/{card_id}/invoice-cycle", params={"year": 2026, "month": 3}
    ).json()
    assert (body["cycle_start"], body["cycle_end"], body["due_date"]) == (
        "2026-02-11",
        "2026-03-10",
        None,
    )


def test_invoice_cycle_requires_boundary_day(client: TestClient):
    card_id = _create_card(client)
    res = client.get(
        f"/credit-cards/{card_id}/invoice-cycle", params={"year": 2026, "month": 3}
    )
    assert res.status_code == 400


def test_open_invoice_defaults_to_current_cycle(client: TestClient):
    card_id = _create_card(client)
    client.put(
        f"/credit-cards/{card_id}/settings", json={"closing_day": 15, "due_day": 23}
    )
    category_id = _create_category(client)
    # Só gastos do ciclo atual e parcelas futuras: nada pendente antes dele.
    _create_credit_expense(client, card_id, category_id, "40.00", "2026-12-16")
    _create_credit_expense(client, card_id, category_id, "90.00", "2027-02-05")

    body = client.get(
        f"/credit-cards/{card_id}/open-invoice", params={"reference": "2026-12-19"}
    ).json()
    assert (body["year"], body["month"]) == (2027, 1)
    assert (body["cycle_start"], body["cycle_end"], body["due_date"]) == (
        "2026-12-16",
        "2027-01-15",
        "2027-01-23",
    )


def test_open_invoice_prefers_oldest_unpaid(client: TestClient):
    card_id = _create_card(client)
    client.put(
        f"/credit-cards/{card_id}/settings", json={"closing_day": 15, "due_day": 23}
    )
    category_id = _create_category(client)
    _create_credit_expense(client, card_id, category_id, "40.00", "2026-12-10")
    _create_credit_expense(client, card_id, category_id, "50.00", "2026-12-16")

    body = client.get(
        f"/credit-cards/{card_id}/open-invoice", params={"reference": "2026-12-19"}
    ).json()
    assert (body["year"], body["month"]) == (2026, 12)
    assert body["due_date"] == "2026-12-23"


def test_open_invoice_requires_boundary_day(client: TestClient):
    card_id = _create_card(client)
    res = client.get(f"/credit-cards/{card_id}/open-invoice")
    assert res.status_code == 400
