from decimal import Decimal

import routes.investments as investments_routes
import services.investment_price_sync as investment_price_sync_service
from fastapi import HTTPException
from fastapi.testclient import TestClient
from services.brapi_client import BrapiQuote


def _mock_quotes_by_ticker(monkeypatch, price_by_ticker: dict[str, str | Decimal]):
    def fake_fetch_quotes(tickers: list[str]):
        results = {}
        for ticker in tickers:
            normalized = str(ticker).strip().upper()
            price = price_by_ticker.get(normalized)
            if price is None:
                continue
            results[normalized] = BrapiQuote(
                ticker=normalized,
                name=f"{normalized} Corp",
                regular_market_price=Decimal(str(price)),
                currency="BRL",
            )
        return results

    monkeypatch.setattr(investments_routes, "fetch_quotes", fake_fetch_quotes)
    monkeypatch.setattr(
        investment_price_sync_service, "fetch_quotes", fake_fetch_quotes
    )


def test_investments_crud_and_history(client: TestClient, monkeypatch):
    _mock_quotes_by_ticker(monkeypatch, {"PETR4": "31.52", "HGLG11": "167.89"})

    create_res = client.post(
        "/investments",
        json={
            "asset_type": "stock",
            "sector": "Energia",
            "ticker": "petr4",
            "name": "",
            "quantity": "10",
            "average_price": "28.45",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["ticker"] == "PETR4"
    assert created["name"] == "PETR4 Corp"
    assert created["current_price"] == "31.5200"
    assert created["price_updated_at"] is not None

    list_res = client.get("/investments")
    assert list_res.status_code == 200
    listed = list_res.json()
    assert len(listed) == 1
    assert listed[0]["current_price"] == "31.5200"

    update_res = client.patch(
        f"/investments/{created['id']}",
        json={
            "asset_type": "fii",
            "sector": "Logistica",
            "ticker": "hglg11",
            "quantity": "8",
            "average_price": "158.00",
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["asset_type"] == "fii"
    assert updated["ticker"] == "HGLG11"
    assert updated["current_price"] == "167.8900"

    history_res = client.get(f"/investments/{created['id']}/price-history")
    assert history_res.status_code == 200
    history = history_res.json()
    assert len(history) == 2
    assert history[0]["ticker"] == "PETR4"
    assert history[0]["price"] == "31.5200"
    assert history[1]["ticker"] == "HGLG11"
    assert history[1]["price"] == "167.8900"

    delete_res = client.delete(f"/investments/{created['id']}")
    assert delete_res.status_code == 204

    list_after_delete_res = client.get("/investments")
    assert list_after_delete_res.status_code == 200
    assert list_after_delete_res.json() == []


def test_sync_investment_prices_endpoint(client: TestClient, monkeypatch):
    _mock_quotes_by_ticker(monkeypatch, {"VALE3": "54.10"})

    create_res = client.post(
        "/investments",
        json={
            "asset_type": "stock",
            "sector": "Mineracao",
            "ticker": "VALE3",
            "name": "Vale",
            "quantity": "5",
            "average_price": "50.00",
        },
    )
    assert create_res.status_code == 201
    investment_id = create_res.json()["id"]

    _mock_quotes_by_ticker(monkeypatch, {"VALE3": "55.25"})
    sync_res = client.post("/investments/sync-prices")
    assert sync_res.status_code == 200
    sync_payload = sync_res.json()
    assert sync_payload["synced_investments"] == 1
    assert sync_payload["synced_tickers"] == 1
    assert sync_payload["captured_at"] is not None

    list_res = client.get("/investments")
    assert list_res.status_code == 200
    assert list_res.json()[0]["current_price"] == "55.2500"

    history_res = client.get(f"/investments/{investment_id}/price-history?limit=10")
    assert history_res.status_code == 200
    history = history_res.json()
    assert len(history) == 2
    assert history[-1]["price"] == "55.2500"


def test_create_investment_allows_null_price_when_brapi_is_unavailable(
    client: TestClient, monkeypatch
):
    def failing_fetch_quotes(_tickers: list[str]):
        raise HTTPException(
            status_code=502,
            detail="Falha ao consultar cotação na BRAPI",
        )

    monkeypatch.setattr(investments_routes, "fetch_quotes", failing_fetch_quotes)
    monkeypatch.setattr(
        investment_price_sync_service,
        "fetch_quotes",
        failing_fetch_quotes,
    )

    create_res = client.post(
        "/investments",
        json={
            "asset_type": "stock",
            "sector": "Energia",
            "ticker": "PETR4",
            "name": "Petrobras",
            "quantity": "10",
            "average_price": "28.45",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["current_price"] is None
    assert created["price_updated_at"] is None


def test_sync_investment_prices_returns_empty_result_when_brapi_is_unavailable(
    client: TestClient, monkeypatch
):
    _mock_quotes_by_ticker(monkeypatch, {"VALE3": "54.10"})

    create_res = client.post(
        "/investments",
        json={
            "asset_type": "stock",
            "sector": "Mineracao",
            "ticker": "VALE3",
            "name": "Vale",
            "quantity": "5",
            "average_price": "50.00",
        },
    )
    assert create_res.status_code == 201

    def failing_fetch_quotes(_tickers: list[str]):
        raise HTTPException(
            status_code=502,
            detail="Falha ao consultar cotação na BRAPI",
        )

    monkeypatch.setattr(investments_routes, "fetch_quotes", failing_fetch_quotes)
    monkeypatch.setattr(
        investment_price_sync_service,
        "fetch_quotes",
        failing_fetch_quotes,
    )

    sync_res = client.post("/investments/sync-prices")
    assert sync_res.status_code == 200
    payload = sync_res.json()
    assert payload["synced_investments"] == 0
    assert payload["synced_tickers"] == 0
    assert payload["captured_at"] is not None


def test_investment_types_defaults_and_crud(client: TestClient):
    list_res = client.get("/investment-types")
    assert list_res.status_code == 200
    defaults = {item["code"]: item for item in list_res.json()}
    assert set(defaults) == {"stock", "fii"}
    assert defaults["stock"]["name"] == "Ação"
    assert defaults["fii"]["investments_count"] == 0

    create_res = client.post("/investment-types", json={"name": "  Renda   Fixa "})
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["name"] == "Renda Fixa"
    assert created["code"] == "renda_fixa"

    duplicate_res = client.post("/investment-types", json={"name": "renda fixa"})
    assert duplicate_res.status_code == 400

    update_res = client.patch(
        f"/investment-types/{created['id']}", json={"name": "Tesouro Direto"}
    )
    assert update_res.status_code == 200
    assert update_res.json()["name"] == "Tesouro Direto"
    assert update_res.json()["code"] == "renda_fixa"

    delete_res = client.delete(f"/investment-types/{created['id']}")
    assert delete_res.status_code == 204

    not_found_res = client.delete(f"/investment-types/{created['id']}")
    assert not_found_res.status_code == 404


def test_investment_with_custom_type_blocks_type_removal(
    client: TestClient, monkeypatch
):
    _mock_quotes_by_ticker(monkeypatch, {"IVVB11": "380.00"})

    type_res = client.post("/investment-types", json={"name": "ETF"})
    assert type_res.status_code == 201
    etf = type_res.json()

    create_res = client.post(
        "/investments",
        json={
            "investment_type_id": etf["id"],
            "ticker": "IVVB11",
            "name": "",
            "quantity": "2",
            "average_price": "350.00",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["investment_type_id"] == etf["id"]
    assert created["investment_type_name"] == "ETF"
    assert created["asset_type"] == "etf"

    listed_types = {item["id"]: item for item in client.get("/investment-types").json()}
    assert listed_types[etf["id"]]["investments_count"] == 1

    delete_res = client.delete(f"/investment-types/{etf['id']}")
    assert delete_res.status_code == 400
    assert "em uso" in delete_res.json()["detail"]


def test_investment_rejects_type_from_unknown_id(client: TestClient, monkeypatch):
    _mock_quotes_by_ticker(monkeypatch, {"PETR4": "31.52"})
    res = client.post(
        "/investments",
        json={
            "investment_type_id": 9999,
            "ticker": "PETR4",
            "quantity": "1",
            "average_price": "10",
        },
    )
    assert res.status_code == 400


def test_cannot_remove_last_investment_type(client: TestClient):
    types = client.get("/investment-types").json()
    first, second = types
    assert client.delete(f"/investment-types/{first['id']}").status_code == 204
    last_res = client.delete(f"/investment-types/{second['id']}")
    assert last_res.status_code == 400


def _latest_snapshot(client: TestClient):
    snapshots = client.get("/bank-accounts/patrimony-snapshots?days=7").json()
    assert snapshots, "esperava ao menos um snapshot"
    return snapshots[-1]


def test_patrimony_snapshot_includes_investment_types(client: TestClient, monkeypatch):
    _mock_quotes_by_ticker(monkeypatch, {"PETR4": "30.00", "HGLG11": "160.00"})

    account_res = client.post(
        "/bank-accounts", json={"name": "Conta", "total_value": "1000.00"}
    )
    assert account_res.status_code == 201

    for payload in (
        {"asset_type": "stock", "ticker": "PETR4", "quantity": "10"},
        {"asset_type": "fii", "ticker": "HGLG11", "quantity": "2"},
    ):
        res = client.post("/investments", json={**payload, "average_price": "1.00"})
        assert res.status_code == 201

    snapshot = _latest_snapshot(client)
    # 1000 (conta) + 10 x 30 (Ação) + 2 x 160 (FII)
    assert snapshot["total_value"] == "1620.00"
    rows = {
        row["account_name"]: row
        for row in snapshot["accounts"]
        if row["investment_type_id"] is not None
    }
    assert rows["Ação"]["total_value"] == "300.00"
    assert rows["FII"]["total_value"] == "320.00"
    assert rows["Ação"]["bank_account_id"] is None

    # Nova cotação no sync gera novo ponto no histórico.
    _mock_quotes_by_ticker(monkeypatch, {"PETR4": "35.00", "HGLG11": "160.00"})
    assert client.post("/investments/sync-prices").status_code == 200
    assert _latest_snapshot(client)["total_value"] == "1670.00"

    count_before = len(client.get("/bank-accounts/patrimony-snapshots?days=7").json())
    assert client.post("/investments/sync-prices").status_code == 200
    count_after = len(client.get("/bank-accounts/patrimony-snapshots?days=7").json())
    assert count_after == count_before  # nada mudou: sem snapshot duplicado

    fii = next(i for i in client.get("/investments").json() if i["ticker"] == "HGLG11")
    assert client.delete(f"/investments/{fii['id']}").status_code == 204
    remaining = _latest_snapshot(client)
    assert remaining["total_value"] == "1350.00"
    assert {row["account_name"] for row in remaining["accounts"]} == {"Conta", "Ação"}


def test_snapshot_uses_average_price_when_quote_is_missing(
    client: TestClient, monkeypatch
):
    def failing_fetch_quotes(_tickers: list[str]):
        raise HTTPException(status_code=502, detail="BRAPI indisponível")

    monkeypatch.setattr(investments_routes, "fetch_quotes", failing_fetch_quotes)
    monkeypatch.setattr(
        investment_price_sync_service, "fetch_quotes", failing_fetch_quotes
    )

    res = client.post(
        "/investments",
        json={
            "asset_type": "stock",
            "ticker": "VALE3",
            "quantity": "4",
            "average_price": "50.00",
        },
    )
    assert res.status_code == 201
    assert res.json()["current_price"] is None
    assert _latest_snapshot(client)["total_value"] == "200.00"
