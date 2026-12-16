import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import recurringExpensesService from "../../../services/recurringExpensesService";
import investmentContributionsService from "../../../services/investmentContributionsService";
import {
  daysBetweenIso,
  upcomingCommitments,
} from "../../../utils/upcomingCommitments";

const WINDOW_DAYS = 30;

const TYPE_CONFIG = {
  recurring: {
    label: "Despesa Recorrente",
    to: "/finances/expenses/recurring",
    badge: "bg-red-100 text-red-700",
  },
  contribution: {
    label: "Aporte",
    to: "/finances/investments/contributions",
    badge: "bg-emerald-100 text-emerald-700",
  },
};

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    weekday: "short",
  });
}

function relativeDay(days) {
  if (days < 0) {
    const late = -days;
    return `Há ${late} ${late === 1 ? "dia" : "dias"}`;
  }
  if (days === 0) return "Hoje";
  if (days === 1) return "Amanhã";
  return `Em ${days} dias`;
}

export default function UpcomingCommitmentsPanel() {
  const [recurring, setRecurring] = useState(null);
  const [contributions, setContributions] = useState(null);
  const [failed, setFailed] = useState(false);
  const today = todayIso();

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      recurringExpensesService.list(),
      investmentContributionsService.list(),
    ]).then(([recurringResult, contributionsResult]) => {
      if (!active) return;
      const pick = (result) =>
        result.status === "fulfilled" && Array.isArray(result.value)
          ? result.value
          : [];
      setRecurring(pick(recurringResult));
      setContributions(pick(contributionsResult));
      setFailed(
        recurringResult.status === "rejected" ||
          contributionsResult.status === "rejected",
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const loading = recurring === null || contributions === null;
  const items = useMemo(
    () =>
      loading
        ? []
        : upcomingCommitments(recurring, contributions, today, WINDOW_DAYS),
    [loading, recurring, contributions, today],
  );
  const totals = useMemo(
    () =>
      items.reduce(
        (acc, item) => {
          acc[item.type] += item.value;
          return acc;
        },
        { recurring: 0, contribution: 0 },
      ),
    [items],
  );
  const overdueCount = items.filter((item) => item.overdue).length;

  return (
    <section className="themed-card themed-border border rounded-xl p-5 mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <div>
          <h2 className="text-xl font-semibold">Próximos Compromissos</h2>
          <p className="themed-muted text-sm">
            Despesas recorrentes e aportes previstos para os próximos{" "}
            {WINDOW_DAYS} dias, além dos atrasados.
          </p>
        </div>
        {!loading && items.length > 0 ? (
          <div className="text-sm themed-muted flex flex-wrap items-center gap-x-4">
            {overdueCount > 0 ? (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-600 text-white">
                {overdueCount} {overdueCount === 1 ? "atrasado" : "atrasados"}
              </span>
            ) : null}
            <span>
              Despesas:{" "}
              <strong className="text-red-600">
                {formatCurrency(totals.recurring)}
              </strong>
            </span>
            <span>
              Aportes:{" "}
              <strong className="text-emerald-600">
                {formatCurrency(totals.contribution)}
              </strong>
            </span>
          </div>
        ) : null}
      </div>

      {failed ? (
        <p className="text-sm text-amber-600 mb-3">
          Não foi possível carregar todos os compromissos.
        </p>
      ) : null}

      {loading ? (
        <p className="themed-muted text-sm">Carregando...</p>
      ) : items.length === 0 ? (
        <p className="themed-muted text-sm">
          Nenhum compromisso atrasado ou nos próximos {WINDOW_DAYS} dias.
          Cadastre em{" "}
          <Link
            to={TYPE_CONFIG.recurring.to}
            className="text-blue-600 hover:underline"
          >
            Despesas Recorrentes
          </Link>{" "}
          ou no{" "}
          <Link
            to={TYPE_CONFIG.contribution.to}
            className="text-blue-600 hover:underline"
          >
            Calendário de Aportes
          </Link>
          .
        </p>
      ) : (
        <ul className="divide-y themed-border">
          {items.map((item) => {
            const config = TYPE_CONFIG[item.type];
            const days = daysBetweenIso(today, item.date);
            return (
              <li key={item.key}>
                <Link
                  to={config.to}
                  className={`flex flex-wrap items-center gap-3 py-3 px-2 -mx-2 rounded-lg transition ${
                    item.overdue
                      ? "bg-red-50 border-l-4 border-red-500 hover:bg-red-100"
                      : "hover:bg-black/5"
                  }`}
                >
                  <div className="w-28 shrink-0">
                    <div className="font-medium">{formatDate(item.date)}</div>
                    <div
                      className={`text-xs ${
                        item.overdue
                          ? "text-red-600 font-semibold"
                          : days <= 3
                            ? "text-amber-600 font-semibold"
                            : "themed-muted"
                      }`}
                    >
                      {relativeDay(days)}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">
                      {item.description}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      {item.overdue ? (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-600 text-white">
                          Atrasado
                        </span>
                      ) : null}
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${config.badge}`}
                      >
                        {config.label}
                      </span>
                      {item.detail ? (
                        <span className="text-xs themed-muted">
                          {item.detail}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="font-semibold whitespace-nowrap">
                    {formatCurrency(item.value)}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
