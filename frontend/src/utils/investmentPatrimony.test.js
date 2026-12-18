import test from "node:test";
import assert from "node:assert/strict";

import {
  buildInvestmentTypeAccounts,
  getInvestmentMarketValue,
} from "./investmentPatrimony.js";

const types = [
  { id: 1, code: "stock", name: "Ação" },
  { id: 2, code: "fii", name: "FII" },
  { id: 3, code: "etf", name: "ETF" },
];

test("groups investments by type using market value and skips empty types", () => {
  const investments = [
    {
      investment_type_id: 1,
      quantity: "10",
      average_price: "20",
      current_price: "25",
      price_updated_at: "2026-12-17T10:00:00",
    },
    {
      investment_type_id: 1,
      quantity: "5",
      average_price: "10",
      current_price: "8",
      price_updated_at: "2026-12-18T10:00:00",
    },
    {
      investment_type_id: 2,
      quantity: "100",
      average_price: "9.5",
      current_price: "10",
    },
  ];

  const accounts = buildInvestmentTypeAccounts(investments, types);

  assert.deepEqual(
    accounts.map((account) => [account.name, account.total_value]),
    [
      ["FII", 1000],
      ["Ação", 290],
    ],
  );
  const stock = accounts.find((account) => account.code === "stock");
  assert.equal(stock.invested_value, 250);
  assert.equal(stock.result, 40);
  assert.equal(stock.result_percentage, 16);
  assert.equal(stock.assets_count, 2);
  assert.equal(stock.last_price_update, "2026-12-18T10:00:00");
});

test("falls back to invested value when an asset has no synced price", () => {
  assert.equal(
    getInvestmentMarketValue({
      quantity: "2",
      average_price: "50",
      current_price: null,
    }),
    100,
  );

  const [account] = buildInvestmentTypeAccounts(
    [
      {
        investment_type_id: 3,
        quantity: "2",
        average_price: "50",
        current_price: null,
      },
    ],
    types,
  );
  assert.equal(account.name, "ETF");
  assert.equal(account.total_value, 100);
  assert.equal(account.unpriced_count, 1);
});

test("uses the type name from the investment when the type list is missing", () => {
  const [account] = buildInvestmentTypeAccounts([
    {
      investment_type_id: 9,
      investment_type_name: "Cripto",
      asset_type: "cripto",
      quantity: "1",
      average_price: "100",
      current_price: "120",
    },
  ]);
  assert.equal(account.name, "Cripto");
  assert.equal(account.total_value, 120);
});
