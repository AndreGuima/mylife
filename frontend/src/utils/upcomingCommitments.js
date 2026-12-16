// Próximos Compromissos: junta as Despesas Recorrentes ainda não lançadas e
// os aportes planejados do Calendário de Aportes que vencem numa janela de
// dias a partir de hoje, além dos atrasados. Datas trafegam como "YYYY-MM-DD".
//
// Atrasados: aportes planejados com data passada (qualquer data) e
// vencimentos de despesas recorrentes não lançados nos últimos `days` dias.
// O limite evita listar meses antigos de despesas que nunca são lançadas.

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function pad(value, size = 2) {
  return String(value).padStart(size, "0");
}

function toIso(year, monthIndex, day) {
  return `${pad(year, 4)}-${pad(monthIndex + 1)}-${pad(day)}`;
}

export function addDaysIso(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return toIso(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function daysBetweenIso(fromIso, toIsoDate) {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIsoDate.split("-").map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000,
  );
}

// Vencimentos mensais de uma despesa recorrente entre `fromIso` e `toIsoDate`
// (inclusive). Dia 31 em meses mais curtos cai no último dia do mês.
function recurringDueDates(item, fromIso, toIsoDate) {
  const dates = [];
  let [year, month] = fromIso.split("-").map(Number);
  let monthIndex = month - 1;
  const [endYear, endMonth] = toIsoDate.split("-").map(Number);

  while (year < endYear || (year === endYear && monthIndex <= endMonth - 1)) {
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const due = toIso(year, monthIndex, Math.min(item.due_day, lastDay));
    if (due >= fromIso && due <= toIsoDate) dates.push(due);
    monthIndex += 1;
    if (monthIndex > 11) {
      monthIndex = 0;
      year += 1;
    }
  }
  return dates;
}

export function upcomingCommitments(
  recurringExpenses,
  contributions,
  todayIso,
  days = 30,
) {
  const horizon = addDaysIso(todayIso, days);
  const overdueFrom = addDaysIso(todayIso, -days);
  const result = [];

  (Array.isArray(recurringExpenses) ? recurringExpenses : [])
    .filter((item) => item.is_active && item.due_day)
    .forEach((item) => {
      const launched = new Set(item.launched_months || []);
      recurringDueDates(item, overdueFrom, horizon)
        .filter((date) => !item.start_date || date >= item.start_date)
        .filter((date) => !launched.has(date.slice(0, 7)))
        .forEach((date) => {
          result.push({
            key: `recurring-${item.id}-${date}`,
            type: "recurring",
            date,
            description: item.description,
            detail: item.expense_category_name || null,
            value: toNumber(item.value),
            overdue: date < todayIso,
          });
        });
    });

  (Array.isArray(contributions) ? contributions : [])
    .filter((item) => item.status === "planned" && item.planned_date <= horizon)
    .forEach((item) => {
      result.push({
        key: `contribution-${item.id}`,
        type: "contribution",
        date: item.planned_date,
        description: item.description,
        detail: item.is_reallocation ? "Remanejamento" : null,
        value: toNumber(item.planned_value),
        overdue: item.planned_date < todayIso,
      });
    });

  return result.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.description.localeCompare(b.description),
  );
}
