import test from "node:test";
import assert from "node:assert/strict";

import {
  addMonthsIso,
  contributionTotalsForMonth,
  groupPlannedByMonth,
  isOverdue,
  realizedByYear,
  summarizeContributions,
} from "./investmentContributions.js";

const items = [
  {
    id: 1,
    status: "done",
    planned_date: "2025-11-10",
    planned_value: "1000.00",
    realized_date: "2025-11-12",
    realized_value: "1200.00",
  },
  {
    id: 2,
    status: "skipped",
    planned_date: "2025-12-10",
    planned_value: "1000.00",
  },
  {
    id: 3,
    status: "planned",
    planned_date: "2026-01-10",
    planned_value: "1000.00",
  },
  {
    id: 4,
    status: "planned",
    planned_date: "2026-02-10",
    planned_value: "500.00",
  },
  {
    id: 5,
    status: "planned",
    planned_date: "2026-02-20",
    planned_value: "250.00",
  },
  {
    id: 6,
    status: "planned",
    planned_date: "2027-03-01",
    planned_value: "9999.00",
  },
  {
    id: 7,
    status: "done",
    planned_date: "2026-01-05",
    planned_value: "300.00",
    realized_date: "2026-01-05",
    realized_value: "300.00",
  },
];

test("addMonthsIso clamps to the last day of the target month", () => {
  assert.equal(addMonthsIso("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonthsIso("2026-11-15", 2), "2027-01-15");
  assert.equal(addMonthsIso("2024-01-31", 1), "2024-02-29");
});

test("isOverdue only flags planned items before today", () => {
  assert.equal(isOverdue(items[2], "2026-01-15"), true);
  assert.equal(isOverdue(items[0], "2026-01-15"), false);
  assert.equal(isOverdue(items[3], "2026-01-15"), false);
});

test("summarizeContributions computes next, commitments and history", () => {
  const summary = summarizeContributions(items, "2026-01-15");
  assert.equal(summary.next.id, 4);
  assert.equal(summary.upcomingCount, 3);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.committedNext12Months, 750);
  assert.equal(summary.totalRealized, 1500);
  assert.equal(summary.doneCount, 2);
  assert.equal(summary.skippedCount, 1);
  assert.equal(summary.completionRate, 50);
});

test("summarizeContributions handles an empty list", () => {
  const summary = summarizeContributions([], "2026-01-15");
  assert.equal(summary.next, null);
  assert.equal(summary.completionRate, null);
  assert.equal(summary.totalRealized, 0);
});

test("groupPlannedByMonth groups planned items with monthly totals", () => {
  const groups = groupPlannedByMonth(items);
  assert.deepEqual(
    groups.map((group) => [group.month, group.items.length, group.total]),
    [
      ["2026-01", 1, 1000],
      ["2026-02", 2, 750],
      ["2027-03", 1, 9999],
    ],
  );
});

test("groupPlannedByMonth keeps reallocations out of new money", () => {
  const [group] = groupPlannedByMonth([
    {
      status: "planned",
      planned_date: "2027-01-04",
      planned_value: 5500,
      is_reallocation: true,
    },
    {
      status: "planned",
      planned_date: "2027-01-15",
      planned_value: "1200.00",
      is_reallocation: false,
    },
    { status: "planned", planned_date: "2027-01-16", planned_value: 300 },
  ]);
  assert.equal(group.total, 7000);
  assert.equal(group.newMoney, 1500);
});

test("realizedByYear sums realized values by realization year", () => {
  assert.deepEqual(realizedByYear(items), [
    { year: "2026", total: 300, count: 1 },
    { year: "2025", total: 1200, count: 1 },
  ]);
});

test("contributionTotalsForMonth splits new money from reallocations", () => {
  const monthItems = [
    { status: "planned", planned_date: "2026-12-05", planned_value: "1000.00" },
    {
      status: "done",
      planned_date: "2026-12-01",
      planned_value: "500.00",
      realized_value: "600.00",
    },
    { status: "skipped", planned_date: "2026-12-20", planned_value: "300.00" },
    { status: "planned", planned_date: "2027-01-05", planned_value: "999.00" },
    {
      status: "planned",
      planned_date: "2026-12-20",
      planned_value: "5500.00",
      is_reallocation: true,
    },
  ];
  assert.deepEqual(contributionTotalsForMonth(monthItems, "2026-12"), {
    newMoney: 1600,
    reallocation: 5500,
  });
  assert.deepEqual(contributionTotalsForMonth(monthItems, "2026-11"), {
    newMoney: 0,
    reallocation: 0,
  });
  assert.deepEqual(contributionTotalsForMonth(null, "2026-12"), {
    newMoney: 0,
    reallocation: 0,
  });
});
