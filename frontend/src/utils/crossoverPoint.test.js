import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCrossoverProjection,
  calculateCrossoverPoint,
  calculateMonthlyContribution,
  calculatePatrimonyDuration,
  simulateContributionScenario,
  sumSelectedAccounts,
} from "./crossoverPoint.js";

const baseInputs = {
  currentAge: 34,
  retirementAge: 60,
  monthlySpending: 4000,
  otherMonthlyIncome: 0,
  withdrawalRate: 5,
  realReturn: 7.5,
  currentInvested: 60000,
};

test("calculateCrossoverPoint matches the reference spreadsheet", () => {
  const r = calculateCrossoverPoint(baseInputs);

  assert.equal(r.valid, true);
  assert.equal(r.requiredMonthlyIncome, 4000);
  assert.equal(r.annualSpending, 48000);
  assert.equal(r.requiredPatrimony, 960000);
  assert.equal(r.yearsToRetirement, 26);
  assert.equal(Math.round(r.crossoverPoint), 146437);
  assert.equal(Math.round(r.progress * 1000) / 10, 41);
  assert.equal(Math.round(r.remainingToCrossover), 86437);
  assert.equal(Math.round(r.monthlyContribution), 617);
  assert.equal(r.reached, false);
});

test("other income reduces the required income and never goes negative", () => {
  const partial = calculateCrossoverPoint({
    ...baseInputs,
    otherMonthlyIncome: 1500,
  });
  assert.equal(partial.requiredMonthlyIncome, 2500);
  assert.equal(partial.requiredPatrimony, 600000);

  const covered = calculateCrossoverPoint({
    ...baseInputs,
    otherMonthlyIncome: 9000,
  });
  assert.equal(covered.requiredMonthlyIncome, 0);
  assert.equal(covered.crossoverPoint, 0);
  assert.equal(covered.reached, true);
  assert.equal(covered.monthlyContribution, 0);
});

test("when already past the crossover point no contribution is needed", () => {
  const r = calculateCrossoverPoint({ ...baseInputs, currentInvested: 200000 });
  assert.equal(r.reached, true);
  assert.equal(r.remainingToCrossover, 0);
  assert.equal(r.monthlyContribution, 0);
});

test("retiring today requires the full patrimony", () => {
  const r = calculateCrossoverPoint({ ...baseInputs, retirementAge: 34 });
  assert.equal(r.yearsToRetirement, 0);
  assert.equal(r.crossoverPoint, 960000);
  assert.equal(r.monthlyContribution, 900000);
});

test("invalid inputs return errors", () => {
  assert.equal(
    calculateCrossoverPoint({ ...baseInputs, withdrawalRate: 0 }).valid,
    false,
  );
  assert.equal(
    calculateCrossoverPoint({ ...baseInputs, retirementAge: 30 }).valid,
    false,
  );
});

test("calculateMonthlyContribution handles zero rate", () => {
  assert.equal(calculateMonthlyContribution(0, 1200, 0, 12), 100);
});

test("buildCrossoverProjection converges at retirement age", () => {
  const rows = buildCrossoverProjection(baseInputs);
  assert.equal(rows.length, 27);
  assert.equal(rows[0].age, 34);
  assert.equal(Math.round(rows[0].crossoverAtAge), 146437);
  assert.equal(rows.at(-1).age, 60);
  assert.equal(Math.round(rows.at(-1).crossoverAtAge), 960000);
});

test("patrimony lasts forever when the return covers the withdrawal", () => {
  const r = calculateCrossoverPoint(baseInputs);
  assert.equal(r.duration.perpetual, true);
  assert.equal(Math.round(r.duration.maxSustainableRate * 10000), 698);
});

test("withdrawal above the sustainable rate depletes the patrimony", () => {
  // 8% de retirada com 7,5% de rendimento: fórmula fechada ≈ 28,4 anos.
  const r = calculateCrossoverPoint({ ...baseInputs, withdrawalRate: 8 });
  assert.equal(r.duration.perpetual, false);
  assert.ok(r.duration.years > 28 && r.duration.years < 29);
});

test("calculatePatrimonyDuration with zero return is a simple division", () => {
  const d = calculatePatrimonyDuration(960000, 48000, 0);
  assert.equal(d.perpetual, false);
  assert.equal(d.years, 20);
});

test("calculatePatrimonyDuration caps very long horizons", () => {
  const d = calculatePatrimonyDuration(1000000, 65430, 0.07, 100);
  assert.equal(d.perpetual, false);
  assert.equal(d.exceedsMaxYears, true);
});

const screenInputs = {
  currentAge: 40,
  retirementAge: 50,
  monthlySpending: 6000,
  otherMonthlyIncome: 0,
  withdrawalRate: 4.5,
  realReturn: 6.5,
  currentInvested: 580000,
};

test("contributing the suggested amount reaches the crossover at retirement", () => {
  const r = simulateContributionScenario({
    ...screenInputs,
    plannedContribution: 3067,
  });

  assert.equal(r.crossoverMonth, 120);
  assert.equal(r.reachedBeforeRetirement, true);
});

test("a bigger contribution reaches the crossover earlier", () => {
  const r = simulateContributionScenario({
    ...screenInputs,
    plannedContribution: 6000,
  });

  assert.ok(r.crossoverMonth > 0 && r.crossoverMonth < 120);
  assert.equal(r.reachedBeforeRetirement, true);
});

test("a smaller contribution only reaches the goal after retirement age", () => {
  const r = simulateContributionScenario({
    ...screenInputs,
    plannedContribution: 1000,
  });

  assert.ok(r.crossoverMonth > 120);
  assert.equal(r.reachedBeforeRetirement, false);
});

test("already past the crossover point means month zero", () => {
  const r = simulateContributionScenario({
    ...screenInputs,
    currentInvested: 900000,
  });

  assert.equal(r.crossoverMonth, 0);
});

test("projection includes the balance with contributions", () => {
  const rows = buildCrossoverProjection({
    ...screenInputs,
    plannedContribution: 3067,
  });
  const last = rows[rows.length - 1];

  assert.ok(Math.abs(last.withContributions - 1600000) < 100);
});

test("withdrawal tax raises the gross withdrawal and the required patrimony", () => {
  const r = calculateCrossoverPoint({ ...baseInputs, withdrawalTax: 5 });

  assert.equal(r.valid, true);
  assert.equal(r.annualSpending, 48000);
  assert.equal(Math.round(r.grossAnnualWithdrawal), 50526);
  assert.equal(Math.round(r.annualTax), 2526);
  assert.equal(Math.round(r.requiredPatrimony), 1010526);
});

test("withdrawal tax must be below 100%", () => {
  assert.equal(
    calculateCrossoverPoint({ ...baseInputs, withdrawalTax: 100 }).valid,
    false,
  );
  assert.equal(
    calculateCrossoverPoint({ ...baseInputs, withdrawalTax: -1 }).valid,
    false,
  );
});

test("sumSelectedAccounts soma apenas as contas selecionadas", () => {
  const accounts = [
    { id: 1, total_value: "1000.50" },
    { id: 2, total_value: "2000" },
    { id: 3, total_value: 500 },
  ];

  assert.equal(sumSelectedAccounts(accounts, [1, 3]), 1500.5);
  assert.equal(sumSelectedAccounts(accounts, []), 0);
  // ids salvos de contas que não existem mais são ignorados
  assert.equal(sumSelectedAccounts(accounts, [2, 99]), 2000);
});

test("sumSelectedAccounts aceita ids de contas bancárias e dinâmicas", () => {
  const accounts = [
    { id: "bank-1", total_value: 1000 },
    { id: "investment-type-2", total_value: 2500.25 },
  ];

  assert.equal(
    sumSelectedAccounts(accounts, ["bank-1", "investment-type-2"]),
    3500.25,
  );
  assert.equal(sumSelectedAccounts(accounts, ["investment-type-2"]), 2500.25);
});
