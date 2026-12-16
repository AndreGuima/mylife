import test from "node:test";
import assert from "node:assert/strict";

import {
  addDaysIso,
  daysBetweenIso,
  upcomingCommitments,
} from "./upcomingCommitments.js";

test("addDaysIso crosses month and year boundaries", () => {
  assert.equal(addDaysIso("2026-12-16", 30), "2027-01-15");
  assert.equal(addDaysIso("2026-02-27", 2), "2026-03-01");
});

test("daysBetweenIso counts calendar days", () => {
  assert.equal(daysBetweenIso("2026-12-16", "2026-12-16"), 0);
  assert.equal(daysBetweenIso("2026-12-16", "2027-01-15"), 30);
});

test("lists unlaunched recurring due dates within the window", () => {
  const recurring = [
    {
      id: 1,
      description: "Condomínio",
      value: "800.00",
      expense_category_name: "Moradia",
      due_day: 10,
      start_date: "2025-01-01",
      is_active: true,
      launched_months: [],
    },
    {
      id: 2,
      description: "Internet",
      value: "100.00",
      due_day: 20,
      start_date: "2025-01-01",
      is_active: true,
      launched_months: ["2026-12"],
    },
    {
      id: 3,
      description: "Inativa",
      value: "50.00",
      due_day: 18,
      start_date: "2025-01-01",
      is_active: false,
    },
    {
      id: 4,
      description: "Sem dia",
      value: "50.00",
      due_day: null,
      start_date: "2025-01-01",
      is_active: true,
    },
  ];

  const result = upcomingCommitments(recurring, [], "2026-12-16");
  assert.deepEqual(
    result.map((item) => [item.description, item.date, item.overdue]),
    // Internet: dezembro já lançado e 20/01 fica fora dos 30 dias, mas
    // novembro não foi lançado. Condomínio 10/11 fica antes da janela.
    [
      ["Internet", "2026-11-20", true],
      ["Condomínio", "2026-12-10", true],
      ["Condomínio", "2027-01-10", false],
    ],
  );
  assert.equal(result[0].type, "recurring");
  assert.equal(result[1].value, 800);
});

test("clamps due day to month end and respects start date", () => {
  const recurring = [
    {
      id: 1,
      description: "Aluguel",
      value: "1000",
      due_day: 31,
      start_date: "2026-01-01",
      is_active: true,
    },
    {
      id: 2,
      description: "Futura",
      value: "10",
      due_day: 5,
      start_date: "2026-04-01",
      is_active: true,
    },
  ];
  const result = upcomingCommitments(recurring, [], "2026-02-10");
  assert.deepEqual(
    result.map((item) => [item.description, item.date]),
    [
      ["Aluguel", "2026-01-31"],
      ["Aluguel", "2026-02-28"],
    ],
  );
});

test("includes only planned contributions within the window, sorted", () => {
  const contributions = [
    {
      id: 1,
      description: "Tesouro",
      status: "planned",
      planned_date: "2026-12-20",
      planned_value: "500",
    },
    {
      id: 2,
      description: "Atrasado",
      status: "planned",
      planned_date: "2026-12-10",
      planned_value: "500",
    },
    {
      id: 3,
      description: "Feito",
      status: "done",
      planned_date: "2026-12-18",
      planned_value: "500",
    },
    {
      id: 4,
      description: "Longe",
      status: "planned",
      planned_date: "2027-02-01",
      planned_value: "500",
    },
    {
      id: 5,
      description: "Caixinha",
      status: "planned",
      planned_date: "2026-12-17",
      planned_value: "200",
      is_reallocation: true,
    },
  ];
  const recurring = [
    {
      id: 9,
      description: "Luz",
      value: "150",
      due_day: 18,
      start_date: "2026-01-01",
      is_active: true,
    },
  ];
  const result = upcomingCommitments(recurring, contributions, "2026-12-16");
  assert.deepEqual(
    result.map((item) => [
      item.type,
      item.description,
      item.date,
      item.overdue,
    ]),
    [
      ["recurring", "Luz", "2026-11-18", true],
      ["contribution", "Atrasado", "2026-12-10", true],
      ["contribution", "Caixinha", "2026-12-17", false],
      ["recurring", "Luz", "2026-12-18", false],
      ["contribution", "Tesouro", "2026-12-20", false],
    ],
  );
  assert.equal(result[2].detail, "Remanejamento");
});

test("lists old planned contributions as overdue", () => {
  const contributions = [
    {
      id: 1,
      description: "Esquecido",
      status: "planned",
      planned_date: "2026-06-01",
      planned_value: "300",
    },
  ];
  const result = upcomingCommitments([], contributions, "2026-12-16");
  assert.equal(result.length, 1);
  assert.equal(result[0].overdue, true);
});
