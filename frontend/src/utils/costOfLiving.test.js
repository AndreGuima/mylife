import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateMonthlyCostOfLiving,
  calculateRecurringMonthlyCost,
  countPeriodMonths,
  sumActiveRecurringExpenses,
} from "./costOfLiving.js";

test("countPeriodMonths counts a full calendar month as 1", () => {
  assert.equal(countPeriodMonths("2026-02-01", "2026-02-28"), 1);
  assert.equal(countPeriodMonths("2026-11-01", "2026-11-30"), 1);
});

test("countPeriodMonths sums several full months", () => {
  assert.equal(countPeriodMonths("2026-01-01", "2026-06-30"), 6);
  assert.equal(countPeriodMonths("2025-11-01", "2026-02-28"), 4);
});

test("countPeriodMonths uses fractions for partial months", () => {
  assert.equal(countPeriodMonths("2026-11-16", "2026-11-30"), 0.5);
  assert.equal(countPeriodMonths("2026-04-16", "2026-05-31"), 1.5);
});

test("countPeriodMonths returns 0 for missing or invalid periods", () => {
  assert.equal(countPeriodMonths("", "2026-01-31"), 0);
  assert.equal(countPeriodMonths("2026-01-01", ""), 0);
  assert.equal(countPeriodMonths("2026-02-01", "2026-01-31"), 0);
  assert.equal(countPeriodMonths("2026-02-30", "2026-03-31"), 0);
});

test("calculateMonthlyCostOfLiving sums debit and credit per month", () => {
  assert.equal(
    calculateMonthlyCostOfLiving({
      debitTotal: 4000,
      creditTotal: 2000,
      fromDate: "2026-01-01",
      toDate: "2026-03-31",
    }),
    2000,
  );
});

test("calculateMonthlyCostOfLiving returns null without a full period", () => {
  assert.equal(
    calculateMonthlyCostOfLiving({
      debitTotal: 100,
      creditTotal: 100,
      fromDate: "",
      toDate: "",
    }),
    null,
  );
});

test("calculateMonthlyCostOfLiving adds the recurring monthly amount", () => {
  assert.equal(
    calculateMonthlyCostOfLiving({
      debitTotal: 1000,
      creditTotal: 2000,
      fromDate: "2026-01-01",
      toDate: "2026-03-31",
      recurringMonthly: 800,
    }),
    1800,
  );
});

test("sumActiveRecurringExpenses ignores inactive items", () => {
  assert.equal(
    sumActiveRecurringExpenses([
      { value: "800.00", is_active: true },
      { value: "150.50", is_active: true },
      { value: "999.00", is_active: false },
    ]),
    950.5,
  );
  assert.equal(sumActiveRecurringExpenses([]), 0);
});

test("calculateRecurringMonthlyCost counts full value when active all period", () => {
  assert.equal(
    calculateRecurringMonthlyCost({
      recurringExpenses: [
        { value: "800.00", is_active: true, start_date: "2025-01-01" },
        { value: "200.00", is_active: false, start_date: "2025-01-01" },
      ],
      fromDate: "2026-01-01",
      toDate: "2026-06-30",
    }),
    800,
  );
});

test("calculateRecurringMonthlyCost prorates items starting mid-period", () => {
  assert.equal(
    calculateRecurringMonthlyCost({
      recurringExpenses: [
        { value: "600.00", is_active: true, start_date: "2026-04-01" },
      ],
      fromDate: "2026-01-01",
      toDate: "2026-06-30",
    }),
    300,
  );
  assert.equal(
    calculateRecurringMonthlyCost({
      recurringExpenses: [
        { value: "600.00", is_active: true, start_date: "2027-01-01" },
      ],
      fromDate: "2026-01-01",
      toDate: "2026-06-30",
    }),
    0,
  );
});

test("calculateRecurringMonthlyCost returns null without a valid period", () => {
  assert.equal(
    calculateRecurringMonthlyCost({
      recurringExpenses: [{ value: 1, is_active: true }],
      fromDate: "",
      toDate: "2026-06-30",
    }),
    null,
  );
});

test("calculateRecurringMonthlyCost skips months already launched", () => {
  assert.equal(
    calculateRecurringMonthlyCost({
      recurringExpenses: [
        {
          value: "600.00",
          is_active: true,
          start_date: "2025-01-01",
          launched_months: ["2026-01", "2026-02", "2025-12"],
        },
      ],
      fromDate: "2026-01-01",
      toDate: "2026-03-31",
    }),
    200,
  );
});
