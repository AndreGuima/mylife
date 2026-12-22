/**
 * Cálculo do "Ponto de Virada" (crossover point / ponto de liberdade).
 *
 * É o patrimônio que você precisa ter investido HOJE para que, apenas com
 * juros compostos (sem novos aportes), ele cresça até o patrimônio necessário
 * para bancar a aposentadoria desejada.
 *
 * Todas as taxas são informadas em percentual (ex.: 5 para 5%) e os valores
 * em reais de hoje (rentabilidade real, já descontada a inflação).
 */

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Aporte mensal (fim de período) necessário para que `presentValue` +
 * aportes alcancem `futureValue` em `months` meses à taxa mensal `monthlyRate`.
 */
export function calculateMonthlyContribution(
  presentValue,
  futureValue,
  monthlyRate,
  months,
) {
  if (months <= 0) {
    return Math.max(futureValue - presentValue, 0);
  }

  const growth = Math.pow(1 + monthlyRate, months);
  const remaining = futureValue - presentValue * growth;

  if (remaining <= 0) {
    return 0;
  }

  if (monthlyRate === 0) {
    return remaining / months;
  }

  return (remaining * monthlyRate) / (growth - 1);
}

/**
 * Quanto tempo um patrimônio aguenta retiradas anuais fixas (em reais de
 * hoje). Convenção conservadora: retira no início do ano e o que sobra rende
 * `realReturn` até o ano seguinte.
 *
 * - `perpetual`: o rendimento cobre a retirada e o patrimônio nunca diminui.
 * - `maxSustainableRate`: maior taxa de retirada que mantém o patrimônio
 *   intacto, r / (1 + r).
 */
export function calculatePatrimonyDuration(
  patrimony,
  annualWithdrawal,
  realReturn,
  maxYears = 100,
) {
  const maxSustainableRate = realReturn > 0 ? realReturn / (1 + realReturn) : 0;
  const base = { maxSustainableRate, exceedsMaxYears: false };

  if (annualWithdrawal <= 0) {
    return { ...base, perpetual: true, years: Infinity };
  }
  if (patrimony * realReturn >= annualWithdrawal * (1 + realReturn)) {
    return { ...base, perpetual: true, years: Infinity };
  }

  let balance = patrimony;
  for (let year = 0; year < maxYears; year += 1) {
    if (balance < annualWithdrawal) {
      return {
        ...base,
        perpetual: false,
        years: year + balance / annualWithdrawal,
      };
    }
    balance = (balance - annualWithdrawal) * (1 + realReturn);
  }

  return { ...base, perpetual: false, years: maxYears, exceedsMaxYears: true };
}

export function calculateCrossoverPoint(inputs) {
  const currentAge = toNumber(inputs.currentAge);
  const retirementAge = toNumber(inputs.retirementAge);
  const monthlySpending = toNumber(inputs.monthlySpending);
  const otherMonthlyIncome = toNumber(inputs.otherMonthlyIncome);
  const withdrawalRate = toNumber(inputs.withdrawalRate) / 100;
  const realReturn = toNumber(inputs.realReturn) / 100;
  const currentInvested = toNumber(inputs.currentInvested);
  const withdrawalTax = toNumber(inputs.withdrawalTax) / 100;

  const errors = [];
  if (withdrawalRate <= 0) {
    errors.push("A taxa de retirada precisa ser maior que zero.");
  }
  if (realReturn <= -1) {
    errors.push("A rentabilidade precisa ser maior que -100%.");
  }
  if (retirementAge < currentAge) {
    errors.push("A idade de aposentadoria é menor que a idade atual.");
  }
  if (withdrawalTax < 0 || withdrawalTax >= 1) {
    errors.push("O imposto na retirada precisa estar entre 0% e 100%.");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const requiredMonthlyIncome = Math.max(
    monthlySpending - otherMonthlyIncome,
    0,
  );
  const annualSpending = requiredMonthlyIncome * 12;
  // O IR é pago na venda: para sobrar o gasto líquido, é preciso retirar mais.
  const grossAnnualWithdrawal = annualSpending / (1 - withdrawalTax);
  const annualTax = grossAnnualWithdrawal - annualSpending;
  const requiredPatrimony = grossAnnualWithdrawal / withdrawalRate;
  const yearsToRetirement = Math.max(retirementAge - currentAge, 0);
  const growthFactor = Math.pow(1 + realReturn, yearsToRetirement);
  const crossoverPoint = requiredPatrimony / growthFactor;

  const progress = crossoverPoint > 0 ? currentInvested / crossoverPoint : 1;
  const remainingToCrossover = Math.max(crossoverPoint - currentInvested, 0);

  const monthlyRate = Math.pow(1 + realReturn, 1 / 12) - 1;
  const monthlyContribution = calculateMonthlyContribution(
    currentInvested,
    requiredPatrimony,
    monthlyRate,
    yearsToRetirement * 12,
  );

  // Quanto o patrimônio atual vira na aposentadoria sem novos aportes.
  const projectedWithoutContributions = currentInvested * growthFactor;

  const duration = calculatePatrimonyDuration(
    requiredPatrimony,
    grossAnnualWithdrawal,
    realReturn,
  );

  return {
    valid: true,
    duration,
    errors: [],
    requiredMonthlyIncome,
    annualSpending,
    grossAnnualWithdrawal,
    annualTax,
    requiredPatrimony,
    yearsToRetirement,
    crossoverPoint,
    progress,
    remainingToCrossover,
    monthlyContribution,
    projectedWithoutContributions,
    reached: currentInvested >= crossoverPoint,
  };
}

/**
 * Simula aportes mensais fixos (fim de mês) e descobre em que mês o
 * patrimônio alcança o ponto de virada.
 *
 * Até a aposentadoria, o alvo de cada mês é o patrimônio necessário trazido
 * a valor presente pelos meses que faltam (a partir dali dá para parar de
 * aportar). Depois da idade de aposentadoria, o alvo passa a ser o próprio
 * patrimônio necessário, ou seja, a data em que daria para se aposentar.
 */
export function simulateContributionScenario(inputs, maxYears = 100) {
  const result = calculateCrossoverPoint(inputs);
  if (!result.valid) {
    return null;
  }

  const contribution = Math.max(toNumber(inputs.plannedContribution), 0);
  const realReturn = toNumber(inputs.realReturn) / 100;
  const monthlyRate = Math.pow(1 + realReturn, 1 / 12) - 1;
  const retirementMonths = result.yearsToRetirement * 12;
  const maxMonths = Math.max(maxYears * 12, retirementMonths);

  let balance = toNumber(inputs.currentInvested);
  let crossoverMonth = null;
  let balanceAtRetirement = null;

  for (let month = 0; month <= maxMonths; month += 1) {
    if (month > 0) {
      balance = balance * (1 + monthlyRate) + contribution;
    }
    if (month === retirementMonths) {
      balanceAtRetirement = balance;
    }
    if (crossoverMonth === null) {
      const monthsLeft = Math.max(retirementMonths - month, 0);
      const target =
        result.requiredPatrimony / Math.pow(1 + monthlyRate, monthsLeft);
      if (balance >= target) {
        crossoverMonth = month;
      }
    }
    if (crossoverMonth !== null && balanceAtRetirement !== null) {
      break;
    }
  }

  return {
    contribution,
    crossoverMonth,
    reachedBeforeRetirement:
      crossoverMonth !== null && crossoverMonth <= retirementMonths,
    balanceAtRetirement,
  };
}

/**
 * Projeção ano a ano do patrimônio atual sem aportes versus a curva do
 * ponto de virada (quanto seria preciso ter em cada idade).
 */
export function buildCrossoverProjection(inputs) {
  const result = calculateCrossoverPoint(inputs);
  if (!result.valid) {
    return [];
  }

  const currentAge = toNumber(inputs.currentAge);
  const realReturn = toNumber(inputs.realReturn) / 100;
  const currentInvested = toNumber(inputs.currentInvested);
  const contribution = Math.max(toNumber(inputs.plannedContribution), 0);
  const monthlyRate = Math.pow(1 + realReturn, 1 / 12) - 1;
  const rows = [];

  for (let year = 0; year <= result.yearsToRetirement; year += 1) {
    const yearsLeft = result.yearsToRetirement - year;
    const months = year * 12;
    const growth = Math.pow(1 + monthlyRate, months);
    const contributed =
      monthlyRate === 0
        ? contribution * months
        : (contribution * (growth - 1)) / monthlyRate;
    rows.push({
      age: currentAge + year,
      invested: currentInvested * Math.pow(1 + realReturn, year),
      withContributions: currentInvested * growth + contributed,
      crossoverAtAge:
        result.requiredPatrimony / Math.pow(1 + realReturn, yearsLeft),
    });
  }

  return rows;
}

// Ids comparados como texto: contas bancárias e contas dinâmicas (por tipo de
// investimento) convivem na mesma lista, ex.: "bank-3", "investment-type-2".
export function sumSelectedAccounts(accounts, selectedIds) {
  const selected = new Set((selectedIds || []).map(String));
  return (accounts || []).reduce(
    (total, account) =>
      selected.has(String(account.id))
        ? total + (Number(account.total_value) || 0)
        : total,
    0,
  );
}
