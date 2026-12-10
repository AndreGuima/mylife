const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseInputDate(value) {
  const match = DATE_PATTERN.exec(value || "");
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return date;
}

function daysInMonth(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Calendar months touched by an inclusive date range ("YYYY-MM-DD"), each
 * with its key ("YYYY-MM") and the fraction of its days covered.
 */
export function listPeriodMonths(fromDate, toDate) {
  const start = parseInputDate(fromDate);
  const end = parseInputDate(toDate);
  if (!start || !end || start > end) return [];

  const result = [];
  let year = start.getUTCFullYear();
  let monthIndex = start.getUTCMonth();
  const endYear = end.getUTCFullYear();
  const endMonthIndex = end.getUTCMonth();

  while (year < endYear || (year === endYear && monthIndex <= endMonthIndex)) {
    const totalDays = daysInMonth(year, monthIndex);
    const isFirst =
      year === start.getUTCFullYear() && monthIndex === start.getUTCMonth();
    const isLast = year === endYear && monthIndex === endMonthIndex;
    const firstDay = isFirst ? start.getUTCDate() : 1;
    const lastDay = isLast ? end.getUTCDate() : totalDays;
    result.push({
      key: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
      fraction: (lastDay - firstDay + 1) / totalDays,
    });

    monthIndex += 1;
    if (monthIndex > 11) {
      monthIndex = 0;
      year += 1;
    }
  }

  return result;
}

/**
 * Number of months covered by an inclusive date range ("YYYY-MM-DD"),
 * where each calendar month counts as the fraction of its days covered.
 * A full calendar month counts as exactly 1.
 */
export function countPeriodMonths(fromDate, toDate) {
  return listPeriodMonths(fromDate, toDate).reduce(
    (acc, month) => acc + month.fraction,
    0,
  );
}

/**
 * Average monthly cost of living for the period, summing debit and credit
 * plus the average monthly amount of recurring expenses (recurringMonthly).
 * Returns null when the period is not fully defined or is invalid.
 */
export function calculateMonthlyCostOfLiving({
  debitTotal,
  creditTotal,
  fromDate,
  toDate,
  recurringMonthly = 0,
}) {
  const months = countPeriodMonths(fromDate, toDate);
  if (months <= 0) return null;
  const total = Number(debitTotal || 0) + Number(creditTotal || 0);
  return total / months + Number(recurringMonthly || 0);
}

/**
 * Sum of the monthly value of the active recurring expenses.
 */
export function sumActiveRecurringExpenses(recurringExpenses = []) {
  return recurringExpenses.reduce(
    (acc, item) => (item?.is_active ? acc + Number(item.value || 0) : acc),
    0,
  );
}

/**
 * Average monthly amount of the active recurring expenses over the period.
 * Each recurring expense only counts from its start_date on, so one that
 * starts in the middle of the period is prorated. Months listed in the
 * item's launched_months ("YYYY-MM") already have a real expense, which is
 * part of the debit/credit totals, so they are not projected again.
 * Returns null when the period is not fully defined or is invalid.
 */
export function calculateRecurringMonthlyCost({
  recurringExpenses = [],
  fromDate,
  toDate,
}) {
  const months = countPeriodMonths(fromDate, toDate);
  if (months <= 0) return null;

  const total = recurringExpenses.reduce((acc, item) => {
    if (!item?.is_active) return acc;
    const start =
      item.start_date && item.start_date > fromDate
        ? item.start_date
        : fromDate;
    const launched = new Set(item.launched_months || []);
    const projectedMonths = listPeriodMonths(start, toDate).reduce(
      (sum, month) => (launched.has(month.key) ? sum : sum + month.fraction),
      0,
    );
    return acc + Number(item.value || 0) * projectedMonths;
  }, 0);

  return total / months;
}
