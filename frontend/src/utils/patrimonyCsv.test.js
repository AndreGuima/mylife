import test from "node:test";
import assert from "node:assert/strict";

import { buildPatrimonyCsv } from "./patrimonyCsv.js";

test("buildPatrimonyCsv gera uma linha por data com total e contas", () => {
  const points = [{ dateKey: "2026-12-01" }, { dateKey: "2026-12-02" }];
  const total = { values: [1500, 2750.5] };
  const accounts = [
    { label: "Reserva", values: [1000, 2000.5] },
    { label: 'Conta; "Corrente"', values: [500, null] },
  ];

  const csv = buildPatrimonyCsv(points, total, accounts);

  assert.equal(
    csv,
    [
      'Data;Total;Reserva;"Conta; ""Corrente"""',
      "01/12/2026;1500,00;1000,00;500,00",
      "02/12/2026;2750,50;2000,50;",
    ].join("\r\n"),
  );
});

test("buildPatrimonyCsv sem pontos retorna apenas o cabeçalho", () => {
  assert.equal(buildPatrimonyCsv([], { values: [] }, []), "Data;Total");
});
