import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import reportsService from "../services/reportsService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";

const PERIOD_BUTTON_BASE =
  "themed-border border rounded px-3 py-2 text-sm hover:opacity-90 transition";
const PERIOD_BUTTON_ACTIVE = "bg-blue-600 text-white border-blue-600";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function countDaysInclusive(fromDate, toDate) {
  if (!fromDate || !toDate) return 0;
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const diff = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY,
  );
  return diff >= 0 ? diff + 1 : 0;
}

function toDateInputValue(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function getShortcutPeriod(shortcut) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();

  if (shortcut === "thisMonth") {
    return {
      fromDate: toDateInputValue(new Date(year, month, 1)),
      toDate: toDateInputValue(new Date(year, month + 1, 0)),
    };
  }

  return {
    fromDate: toDateInputValue(new Date(year, month - 1, 1)),
    toDate: toDateInputValue(new Date(year, month, 0)),
  };
}

export default function EntriesVsExpenses() {
  const [rows, setRows] = useState([]);
  const [fromDate, setFromDate] = useState(() => {
    return getShortcutPeriod("thisMonth").fromDate;
  });
  const [toDate, setToDate] = useState(() => {
    return getShortcutPeriod("thisMonth").toDate;
  });
  const [appliedPeriod, setAppliedPeriod] = useState(() =>
    getShortcutPeriod("thisMonth"),
  );
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  async function loadData(period = { fromDate, toDate }) {
    const currentRequestId = requestId.current + 1;
    requestId.current = currentRequestId;
    setLoading(true);
    try {
      const data = await reportsService.dailyCashflow({
        from: period.fromDate,
        to: period.toDate,
      });
      if (currentRequestId === requestId.current) {
        setRows(Array.isArray(data) ? data : []);
        setAppliedPeriod({
          fromDate: period.fromDate,
          toDate: period.toDate,
        });
      }
    } catch (err) {
      if (currentRequestId === requestId.current) {
        notify.error(
          getApiErrorMessage(err, "Erro ao carregar entradas e saídas"),
        );
      }
    } finally {
      if (currentRequestId === requestId.current) {
        setLoading(false);
      }
    }
  }

  function applyPeriod(shortcut) {
    const period = getShortcutPeriod(shortcut);
    setFromDate(period.fromDate);
    setToDate(period.toDate);
    void loadData(period);
  }

  useEffect(() => {
    const run = async () => {
      await loadData();
    };

    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc.incomings += Number(r.incomings || 0);
        acc.outgoings += Number(r.outgoings || 0);
        return acc;
      },
      { incomings: 0, outgoings: 0 },
    );
  }, [rows]);

  const periodDays = countDaysInclusive(
    appliedPeriod.fromDate,
    appliedPeriod.toDate,
  );
  const dailyAverages = {
    incomings: periodDays > 0 ? totals.incomings / periodDays : 0,
    outgoings: periodDays > 0 ? totals.outgoings / periodDays : 0,
  };

  const isShortcutActive = (shortcut) => {
    const period = getShortcutPeriod(shortcut);
    return (
      appliedPeriod.fromDate === period.fromDate &&
      appliedPeriod.toDate === period.toDate
    );
  };

  const getPeriodButtonClass = (shortcut) =>
    `${PERIOD_BUTTON_BASE} ${
      isShortcutActive(shortcut) ? PERIOD_BUTTON_ACTIVE : ""
    }`;

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold">Entrada x Saídas</h1>
        <div className="flex items-center gap-2">
          <Link
            to="/finances"
            className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
          >
            Voltar para Finanças
          </Link>
        </div>
      </div>

      <p className="themed-muted mb-6">
        Balanço diário entre entradas e saídas.
      </p>

      <div className="themed-card themed-border border rounded-xl p-4 mb-4">
        <div className="flex flex-wrap gap-2 mb-3">
          <button
            type="button"
            onClick={() => applyPeriod("thisMonth")}
            className={getPeriodButtonClass("thisMonth")}
            aria-pressed={isShortcutActive("thisMonth")}
            disabled={loading}
          >
            Mês Atual
          </button>
          <button
            type="button"
            onClick={() => applyPeriod("lastMonth")}
            className={getPeriodButtonClass("lastMonth")}
            aria-pressed={isShortcutActive("lastMonth")}
            disabled={loading}
          >
            Mês Passado
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input
            type="date"
            className="themed-input rounded px-3 py-2"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <input
            type="date"
            className="themed-input rounded px-3 py-2"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadData({ fromDate, toDate })}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
              disabled={loading}
            >
              {loading ? "Carregando..." : "Filtrar"}
            </button>
          </div>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-4 mb-4">
        <div className="flex items-baseline justify-between mb-2">
          <h2 className="text-lg font-semibold">Médias Diárias</h2>
          <span className="themed-muted text-sm">
            {periodDays} {periodDays === 1 ? "dia" : "dias"} no período
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="themed-muted text-sm">Entradas / dia</div>
            <div className="text-2xl font-bold">
              {formatCurrency(dailyAverages.incomings)}
            </div>
          </div>
          <div>
            <div className="themed-muted text-sm">Saídas / dia</div>
            <div className="text-2xl font-bold">
              {formatCurrency(dailyAverages.outgoings)}
            </div>
          </div>
          <div>
            <div className="themed-muted text-sm">Diferença / dia</div>
            <div className="text-2xl font-bold">
              {formatCurrency(
                dailyAverages.incomings - dailyAverages.outgoings,
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-4 mb-4">
        <h2 className="text-lg font-semibold mb-2">Totais</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="themed-muted text-sm">Entradas</div>
            <div className="text-2xl font-bold">
              {totals.incomings.toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </div>
          </div>
          <div>
            <div className="themed-muted text-sm">Saídas</div>
            <div className="text-2xl font-bold">
              {totals.outgoings.toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </div>
          </div>
          <div>
            <div className="themed-muted text-sm">Diferença</div>
            <div className="text-2xl font-bold">
              {(totals.incomings - totals.outgoings).toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-4">
        <h2 className="text-lg font-semibold mb-2">Por Dia</h2>
        {rows.length === 0 ? (
          <p className="themed-muted">
            Nenhum registro encontrado para o período.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b themed-border">
                  <th className="py-2 pr-2">Data</th>
                  <th className="py-2 pr-2">Entradas</th>
                  <th className="py-2 pr-2">Saídas</th>
                  <th className="py-2 pr-2">Diferença</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.date} className="border-b themed-border">
                    <td className="py-2 pr-2">{r.date}</td>
                    <td className="py-2 pr-2">
                      {Number(r.incomings || 0).toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    </td>
                    <td className="py-2 pr-2">
                      {Number(r.outgoings || 0).toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    </td>
                    <td className="py-2 pr-2">
                      {(
                        Number(r.incomings || 0) - Number(r.outgoings || 0)
                      ).toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
