// Regras do Calendário de Aportes. Datas trafegam como "YYYY-MM-DD", então
// a comparação de strings já respeita a ordem cronológica.

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function addMonthsIso(isoDate, months) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const monthIndex = month - 1 + months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const targetDay = Math.min(day, lastDay);
  return [
    String(targetYear).padStart(4, "0"),
    String(targetMonth + 1).padStart(2, "0"),
    String(targetDay).padStart(2, "0"),
  ].join("-");
}

export function isOverdue(item, todayIso) {
  return item.status === "planned" && item.planned_date < todayIso;
}

export function summarizeContributions(items, todayIso) {
  const list = Array.isArray(items) ? items : [];
  const horizon = addMonthsIso(todayIso, 12);

  const upcoming = list
    .filter(
      (item) => item.status === "planned" && item.planned_date >= todayIso,
    )
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  const overdue = list.filter((item) => isOverdue(item, todayIso));
  const done = list.filter((item) => item.status === "done");
  const skipped = list.filter((item) => item.status === "skipped");

  const committedNext12Months = upcoming
    .filter((item) => item.planned_date < horizon)
    .reduce((acc, item) => acc + toNumber(item.planned_value), 0);
  const totalRealized = done.reduce(
    (acc, item) => acc + toNumber(item.realized_value ?? item.planned_value),
    0,
  );

  // Compromissos cujo prazo já chegou: realizados, pulados ou atrasados.
  const dueCount = done.length + skipped.length + overdue.length;

  return {
    next: upcoming[0] || null,
    upcomingCount: upcoming.length,
    overdueCount: overdue.length,
    doneCount: done.length,
    skippedCount: skipped.length,
    committedNext12Months,
    totalRealized,
    completionRate: dueCount > 0 ? (done.length / dueCount) * 100 : null,
  };
}

export function groupPlannedByMonth(items) {
  const groups = new Map();
  (Array.isArray(items) ? items : [])
    .filter((item) => item.status === "planned")
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date))
    .forEach((item) => {
      const key = item.planned_date.slice(0, 7);
      if (!groups.has(key))
        groups.set(key, { month: key, items: [], total: 0, newMoney: 0 });
      const group = groups.get(key);
      group.items.push(item);
      const value = toNumber(item.planned_value);
      group.total += value;
      if (!item.is_reallocation) group.newMoney += value;
    });
  return [...groups.values()];
}

export function realizedByYear(items) {
  const years = new Map();
  (Array.isArray(items) ? items : [])
    .filter((item) => item.status === "done")
    .forEach((item) => {
      const year = (item.realized_date || item.planned_date).slice(0, 4);
      const current = years.get(year) || { year, total: 0, count: 0 };
      current.total += toNumber(item.realized_value ?? item.planned_value);
      current.count += 1;
      years.set(year, current);
    });
  return [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
}

// Totais agendados para o mês ("YYYY-MM") no Calendário de Aportes: soma os
// planejados e os realizados (pelo valor realizado); ignora os pulados.
// Remanejamentos (dinheiro que já estava investido mudando de lugar) ficam
// separados de `newMoney`, o único que conta como aporte de verdade.
export function contributionTotalsForMonth(items, monthKey) {
  return (Array.isArray(items) ? items : [])
    .filter(
      (item) =>
        item.status !== "skipped" && item.planned_date.startsWith(monthKey),
    )
    .reduce(
      (acc, item) => {
        const value = toNumber(
          item.status === "done"
            ? (item.realized_value ?? item.planned_value)
            : item.planned_value,
        );
        if (item.is_reallocation) acc.reallocation += value;
        else acc.newMoney += value;
        return acc;
      },
      { newMoney: 0, reallocation: 0 },
    );
}
