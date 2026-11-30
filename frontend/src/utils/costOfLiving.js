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
 * Number of months covered by an inclusive date range ("YYYY-MM-DD"),
 * where each calendar month counts as the fraction of its days covered.
 * A full calendar month counts as exactly 1.
 */
export function countPeriodMonths(fromDate, toDate) {
  const start = parseInputDate(fromDate);
  const end = parseInputDate(toDate);
  if (!start || !end || start > end) return 0;

  let months = 0;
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
    months += (lastDay - firstDay + 1) / totalDays;

    monthIndex += 1;
    if (monthIndex > 11) {
      monthIndex = 0;
      year += 1;
    }
  }

  return months;
}

/**
 * Average monthly cost of living for the period, summing debit and credit.
 * Returns null when the period is not fully defined or is invalid.
 */
export function calculateMonthlyCostOfLiving({
  debitTotal,
  creditTotal,
  fromDate,
  toDate,
}) {
  const months = countPeriodMonths(fromDate, toDate);
  if (months <= 0) return null;
  const total = Number(debitTotal || 0) + Number(creditTotal || 0);
  return total / months;
}
