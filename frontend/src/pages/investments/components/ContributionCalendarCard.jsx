import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import investmentContributionsService from "../../../services/investmentContributionsService";
import { summarizeContributions } from "../../../utils/investmentContributions";

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR");
}

export default function ContributionCalendarCard({ formatCurrency }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    let active = true;
    investmentContributionsService
      .list()
      .then((data) => active && setItems(Array.isArray(data) ? data : []))
      .catch(() => active && setItems([]));
    return () => {
      active = false;
    };
  }, []);

  const summary = useMemo(
    () => (items ? summarizeContributions(items, todayIso()) : null),
    [items],
  );

  let content;
  if (!summary) {
    content = <p className="themed-muted text-sm mt-1 mb-4">Carregando...</p>;
  } else if (summary.next) {
    content = (
      <>
        <p className="text-2xl font-bold">
          {formatCurrency(Number(summary.next.planned_value))}
        </p>
        <p className="themed-muted text-sm mt-1 mb-4">
          Próximo em {formatDate(summary.next.planned_date)}
          {summary.overdueCount > 0 ? (
            <span className="block text-red-600">
              {summary.overdueCount} em atraso
            </span>
          ) : null}
        </p>
      </>
    );
  } else {
    content = (
      <p className="themed-muted text-sm mt-1 mb-4">
        {summary.overdueCount > 0
          ? `${summary.overdueCount} aporte(s) em atraso.`
          : "Planeje seus próximos aportes."}
      </p>
    );
  }

  return (
    <div className="themed-card themed-border border rounded-xl p-5 min-w-0">
      <h2 className="font-semibold mb-1">Calendário de Aportes</h2>
      {content}
      <Link
        to="/finances/investments/contributions"
        className="inline-flex items-center justify-center bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded"
      >
        Abrir calendário
      </Link>
    </div>
  );
}
