import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import investmentContributionsService from "../services/investmentContributionsService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import {
  groupPlannedByMonth,
  isOverdue,
  realizedByYear,
  summarizeContributions,
} from "../utils/investmentContributions";

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatCurrencyInput(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  return (Number(digits) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseCurrencyInput(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return 0;
  return Number(digits) / 100;
}

function valueToInput(value) {
  return formatCurrencyInput(Math.round(Number(value || 0) * 100));
}

function toDateInputValue(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR");
}

function formatMonth(monthKey) {
  const label = new Date(`${monthKey}-01T00:00:00`).toLocaleDateString(
    "pt-BR",
    { month: "long", year: "numeric" },
  );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function sortByDate(items) {
  return [...items].sort(
    (a, b) =>
      a.planned_date.localeCompare(b.planned_date) ||
      Number(a.id) - Number(b.id),
  );
}

function getInitialForm() {
  return {
    description: "",
    plannedDate: toDateInputValue(new Date()),
    value: "",
    repeatMonths: "1",
    notes: "",
    isReallocation: false,
  };
}

const STATUS_LABELS = {
  done: "Aportado",
  skipped: "Pulado",
  planned: "Planejado",
};

export default function InvestmentContributions() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(getInitialForm);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [completeItem, setCompleteItem] = useState(null);
  const [completeForm, setCompleteForm] = useState({ date: "", value: "" });
  const [completing, setCompleting] = useState(false);
  const [historyYear, setHistoryYear] = useState("");
  const topRef = useRef(null);
  const bottomRef = useRef(null);
  const today = toDateInputValue(new Date());

  const summary = useMemo(
    () => summarizeContributions(items, today),
    [items, today],
  );
  const plannedGroups = useMemo(() => groupPlannedByMonth(items), [items]);
  const yearlyTotals = useMemo(() => realizedByYear(items), [items]);
  const history = useMemo(
    () =>
      items
        .filter((item) => item.status !== "planned")
        .filter((item) =>
          historyYear
            ? (item.realized_date || item.planned_date).startsWith(historyYear)
            : true,
        )
        .sort((a, b) =>
          (b.realized_date || b.planned_date).localeCompare(
            a.realized_date || a.planned_date,
          ),
        ),
    [items, historyYear],
  );
  const historyYears = useMemo(
    () =>
      [
        ...new Set(
          items
            .filter((item) => item.status !== "planned")
            .map((item) =>
              (item.realized_date || item.planned_date).slice(0, 4),
            ),
        ),
      ].sort((a, b) => b.localeCompare(a)),
    [items],
  );

  useEffect(() => {
    investmentContributionsService
      .list()
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch((err) =>
        notify.error(getApiErrorMessage(err, "Erro ao carregar aportes")),
      )
      .finally(() => setLoading(false));
  }, []);

  function upsertItems(savedList) {
    setItems((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      savedList.forEach((saved) => byId.set(saved.id, saved));
      return sortByDate([...byId.values()]);
    });
  }

  function resetForm() {
    setForm(getInitialForm());
    setEditingId(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const description = form.description.trim();
    const value = parseCurrencyInput(form.value);
    const repeatMonths = Number(form.repeatMonths || 1);

    if (!description) {
      notify.error("Informe a descrição");
      return;
    }
    if (!form.plannedDate) {
      notify.error("Informe a data do aporte");
      return;
    }
    if (value <= 0) {
      notify.error("Informe um valor maior que zero");
      return;
    }
    if (
      !editingId &&
      (!Number.isInteger(repeatMonths) ||
        repeatMonths < 1 ||
        repeatMonths > 120)
    ) {
      notify.error("A repetição deve ser entre 1 e 120 meses");
      return;
    }

    const payload = {
      description,
      planned_date: form.plannedDate,
      planned_value: value.toFixed(2),
      notes: form.notes.trim() || null,
      is_reallocation: form.isReallocation,
    };

    setSaving(true);
    try {
      if (editingId) {
        upsertItems([
          await investmentContributionsService.update(editingId, payload),
        ]);
        notify.success("Compromisso atualizado");
      } else {
        const created = await investmentContributionsService.create({
          ...payload,
          repeat_months: repeatMonths,
        });
        upsertItems(Array.isArray(created) ? created : []);
        notify.success(
          repeatMonths > 1
            ? `${repeatMonths} aportes agendados`
            : "Aporte agendado",
        );
      }
      resetForm();
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao salvar aporte"));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(item) {
    setCompleteItem(null);
    setEditingId(item.id);
    setForm({
      description: item.description || "",
      plannedDate: item.planned_date,
      value: valueToInput(item.planned_value),
      repeatMonths: "1",
      notes: item.notes || "",
      isReallocation: Boolean(item.is_reallocation),
    });
    topRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  function openComplete(item) {
    setCompleteItem(item);
    setCompleteForm({
      date: item.planned_date < today ? today : item.planned_date,
      value: valueToInput(item.planned_value),
    });
  }

  async function handleComplete(e) {
    e.preventDefault();
    if (!completeItem) return;
    const value = parseCurrencyInput(completeForm.value);
    if (!completeForm.date) {
      notify.error("Informe a data do aporte");
      return;
    }
    if (value <= 0) {
      notify.error("Informe um valor maior que zero");
      return;
    }

    setCompleting(true);
    try {
      upsertItems([
        await investmentContributionsService.complete(completeItem.id, {
          realized_date: completeForm.date,
          realized_value: value.toFixed(2),
        }),
      ]);
      notify.success(`Aporte de ${formatCurrency(value)} registrado`);
      setCompleteItem(null);
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao registrar aporte"));
    } finally {
      setCompleting(false);
    }
  }

  async function changeStatus(item, status, successMessage) {
    setBusyId(item.id);
    try {
      upsertItems([
        await investmentContributionsService.update(item.id, { status }),
      ]);
      notify.success(successMessage);
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao atualizar aporte"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(item) {
    setBusyId(item.id);
    try {
      await investmentContributionsService.remove(item.id);
      setItems((prev) => prev.filter((current) => current.id !== item.id));
      if (editingId === item.id) resetForm();
      if (completeItem?.id === item.id) setCompleteItem(null);
      notify.success("Aporte removido");
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao remover aporte"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div ref={topRef} className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6 gap-3">
        <h1 className="text-3xl font-bold">Calendário de Aportes</h1>
        <Link
          to="/finances/investments"
          className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
        >
          Voltar para Investimentos
        </Link>
      </div>

      <p className="themed-muted mb-6">
        Registre os aportes que você se compromete a fazer, avulsos ou mensais,
        e marque cada um como “Aportei” quando ele acontecer. Assim você
        acompanha o que vem pela frente e constrói o histórico de tudo que já
        investiu ao longo da vida.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="themed-card themed-border border rounded-xl p-5 min-w-0">
          <h2 className="font-semibold mb-1">Próximo Aporte</h2>
          {summary.next ? (
            <>
              <p className="text-2xl font-bold">
                {formatCurrency(summary.next.planned_value)}
              </p>
              <p className="themed-muted text-sm mt-1">
                {formatDate(summary.next.planned_date)} ·{" "}
                {summary.next.description}
              </p>
            </>
          ) : (
            <p className="themed-muted text-sm mt-1">Nenhum agendado</p>
          )}
        </div>

        <div className="themed-card themed-border border rounded-xl p-5 min-w-0">
          <h2 className="font-semibold mb-1">Comprometido</h2>
          <p className="text-2xl font-bold">
            {formatCurrency(summary.committedNext12Months)}
          </p>
          <p className="themed-muted text-sm mt-1">Nos próximos 12 meses</p>
        </div>

        <div className="themed-card themed-border border rounded-xl p-5 min-w-0">
          <h2 className="font-semibold mb-1">Total Aportado</h2>
          <p className="text-2xl font-bold">
            {formatCurrency(summary.totalRealized)}
          </p>
          <p className="themed-muted text-sm mt-1">
            {summary.doneCount} aporte(s) realizados
          </p>
        </div>

        <div className="themed-card themed-border border rounded-xl p-5 min-w-0">
          <h2 className="font-semibold mb-1">Compromissos Cumpridos</h2>
          <p className="text-2xl font-bold">
            {summary.completionRate === null
              ? "-"
              : `${summary.completionRate.toFixed(0)}%`}
          </p>
          <p
            className={`text-sm mt-1 ${
              summary.overdueCount > 0 ? "text-red-600" : "themed-muted"
            }`}
          >
            {summary.overdueCount > 0
              ? `${summary.overdueCount} em atraso`
              : "Nenhum em atraso"}
          </p>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <h2 className="text-xl font-semibold mb-4">
          {editingId ? "Alterar Compromisso" : "Novo Compromisso de Aporte"}
        </h2>

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 md:grid-cols-2 gap-3"
        >
          <label className="text-sm">
            <span className="block themed-muted mb-1">Descrição</span>
            <input
              type="text"
              maxLength={255}
              className="themed-input rounded px-3 py-2 w-full"
              placeholder="Ex.: Aporte mensal, 13º salário"
              value={form.description}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
            />
          </label>

          <label className="text-sm">
            <span className="block themed-muted mb-1">Valor</span>
            <input
              type="text"
              inputMode="decimal"
              className="themed-input rounded px-3 py-2 w-full"
              placeholder="0,00"
              value={form.value}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  value: formatCurrencyInput(e.target.value),
                }))
              }
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="block themed-muted mb-1">
                {editingId ? "Data" : "Data do 1º aporte"}
              </span>
              <input
                type="date"
                className="themed-input rounded px-3 py-2 w-full"
                value={form.plannedDate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, plannedDate: e.target.value }))
                }
              />
            </label>

            {editingId ? null : (
              <label className="text-sm">
                <span className="block themed-muted mb-1">
                  Repetir por (meses)
                </span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  className="themed-input rounded px-3 py-2 w-full"
                  value={form.repeatMonths}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      repeatMonths: e.target.value,
                    }))
                  }
                />
              </label>
            )}
          </div>

          <label className="text-sm">
            <span className="block themed-muted mb-1">Observações</span>
            <input
              type="text"
              maxLength={500}
              className="themed-input rounded px-3 py-2 w-full"
              placeholder="Opcional (ex.: destino do aporte)"
              value={form.notes}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, notes: e.target.value }))
              }
            />
          </label>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.isReallocation}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  isReallocation: e.target.checked,
                }))
              }
            />
            <span>
              Remanejamento
              <span className="block text-xs themed-muted">
                Dinheiro que já está investido mudando de lugar (ex.: caixinha →
                Tesouro). Não conta como dinheiro novo no Ponto de Virada.
              </span>
            </span>
          </label>

          {!editingId && Number(form.repeatMonths) > 1 ? (
            <p className="md:col-span-2 text-sm themed-muted">
              Serão criados {form.repeatMonths} compromissos mensais de{" "}
              {formatCurrency(parseCurrencyInput(form.value))}, totalizando{" "}
              {formatCurrency(
                parseCurrencyInput(form.value) * Number(form.repeatMonths),
              )}
              .
            </p>
          ) : null}

          <div className="md:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? "Salvando..." : editingId ? "Atualizar" : "Agendar"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="themed-card themed-border border px-4 py-2 rounded hover:opacity-90"
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      </div>

      {completeItem ? (
        <div className="themed-card border-2 border-blue-600 rounded-xl p-5 mt-6">
          <h2 className="text-xl font-semibold mb-1">
            Registrar aporte: {completeItem.description}
          </h2>
          <p className="themed-muted text-sm mb-4">
            Planejado para {formatDate(completeItem.planned_date)} no valor de{" "}
            {formatCurrency(completeItem.planned_value)}. Informe quando e
            quanto você realmente aportou.
          </p>
          <form
            onSubmit={handleComplete}
            className="grid grid-cols-1 md:grid-cols-2 gap-3"
          >
            <label className="text-sm">
              <span className="block themed-muted mb-1">Data do aporte</span>
              <input
                type="date"
                className="themed-input rounded px-3 py-2 w-full"
                value={completeForm.date}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, date: e.target.value }))
                }
              />
            </label>

            <label className="text-sm">
              <span className="block themed-muted mb-1">Valor aportado</span>
              <input
                type="text"
                inputMode="decimal"
                className="themed-input rounded px-3 py-2 w-full"
                value={completeForm.value}
                onChange={(e) =>
                  setCompleteForm((prev) => ({
                    ...prev,
                    value: formatCurrencyInput(e.target.value),
                  }))
                }
              />
            </label>

            <div className="md:col-span-2 flex gap-2">
              <button
                type="submit"
                disabled={completing}
                className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
              >
                {completing ? "Salvando..." : "Confirmar aporte"}
              </button>
              <button
                type="button"
                onClick={() => setCompleteItem(null)}
                className="themed-card themed-border border px-4 py-2 rounded hover:opacity-90"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <h2 className="text-xl font-semibold mb-4">Próximos Compromissos</h2>
        {loading ? (
          <p className="themed-muted">Carregando...</p>
        ) : plannedGroups.length === 0 ? (
          <p className="themed-muted">Nenhum aporte agendado.</p>
        ) : (
          <div className="space-y-5">
            {plannedGroups.map((group) => (
              <div key={group.month}>
                <div className="flex items-baseline justify-between border-b themed-border pb-1 mb-2">
                  <h3 className="font-semibold">{formatMonth(group.month)}</h3>
                  <span className="text-sm themed-muted text-right">
                    {formatCurrency(group.total)} · Dinheiro novo:{" "}
                    <span className="font-semibold">
                      {formatCurrency(group.newMoney)}
                    </span>
                  </span>
                </div>
                <ul className="space-y-2">
                  {group.items.map((item) => {
                    const overdue = isOverdue(item, today);
                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-medium">
                            {formatDate(item.planned_date)}
                          </span>{" "}
                          · {item.description}
                          {item.is_reallocation ? (
                            <span className="ml-2 text-xs font-medium px-1.5 py-0.5 rounded bg-slate-500/20 themed-muted">
                              Remanejamento
                            </span>
                          ) : null}
                          {overdue ? (
                            <span className="ml-2 text-xs font-medium text-red-600">
                              Em atraso
                            </span>
                          ) : null}
                          {item.notes ? (
                            <span className="block text-xs themed-muted">
                              {item.notes}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-3 whitespace-nowrap">
                          <span className="font-semibold">
                            {formatCurrency(item.planned_value)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openComplete(item)}
                            className="themed-link hover:underline font-medium"
                          >
                            Aportei
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              changeStatus(item, "skipped", "Aporte pulado")
                            }
                            className="themed-link hover:underline disabled:opacity-50"
                          >
                            Pular
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="themed-link hover:underline"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleRemove(item)}
                            className="text-red-600 hover:underline disabled:opacity-50"
                          >
                            Remover
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-xl font-semibold">Histórico de Aportes</h2>
          {historyYears.length > 0 ? (
            <select
              className="themed-input rounded px-3 py-2 text-sm"
              value={historyYear}
              onChange={(e) => setHistoryYear(e.target.value)}
            >
              <option value="">Todos os anos</option>
              {historyYears.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {yearlyTotals.length > 0 ? (
          <div className="flex flex-wrap gap-2 mb-4">
            {yearlyTotals.map((entry) => (
              <button
                key={entry.year}
                type="button"
                onClick={() =>
                  setHistoryYear((prev) =>
                    prev === entry.year ? "" : entry.year,
                  )
                }
                className={`themed-border border rounded-lg px-3 py-2 text-left text-sm ${
                  historyYear === entry.year ? "border-blue-600" : ""
                }`}
              >
                <span className="block themed-muted">{entry.year}</span>
                <span className="font-semibold">
                  {formatCurrency(entry.total)}
                </span>
                <span className="themed-muted"> · {entry.count} aporte(s)</span>
              </button>
            ))}
          </div>
        ) : null}

        {history.length === 0 ? (
          <p className="themed-muted">
            Nenhum aporte registrado ainda. Use “Aportei” nos compromissos
            acima.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="themed-muted border-b themed-border">
                  <th className="py-2 pr-4">Data</th>
                  <th className="py-2 pr-4">Descrição</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Planejado</th>
                  <th className="py-2 pr-4 text-right">Aportado</th>
                  <th className="py-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr
                    key={item.id}
                    className={`border-b themed-border last:border-0 ${
                      item.status === "skipped" ? "opacity-60" : ""
                    }`}
                  >
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatDate(item.realized_date || item.planned_date)}
                    </td>
                    <td className="py-2 pr-4">
                      {item.description}
                      {item.is_reallocation ? (
                        <span className="ml-2 text-xs font-medium px-1.5 py-0.5 rounded bg-slate-500/20 themed-muted">
                          Remanejamento
                        </span>
                      ) : null}
                      {item.notes ? (
                        <span className="block text-xs themed-muted">
                          {item.notes}
                        </span>
                      ) : null}
                    </td>
                    <td
                      className={`py-2 pr-4 ${
                        item.status === "done" ? "text-green-600" : ""
                      }`}
                    >
                      {STATUS_LABELS[item.status]}
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap">
                      {formatCurrency(item.planned_value)}
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap font-semibold">
                      {item.status === "done"
                        ? formatCurrency(item.realized_value)
                        : "-"}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <div className="inline-flex gap-3">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() =>
                            changeStatus(
                              item,
                              "planned",
                              "Aporte voltou para os compromissos",
                            )
                          }
                          className="themed-link hover:underline disabled:opacity-50"
                        >
                          Desfazer
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleRemove(item)}
                          className="text-red-600 hover:underline disabled:opacity-50"
                        >
                          Remover
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div ref={bottomRef} />

      <div className="fixed bottom-6 right-6 z-40 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => topRef.current?.scrollIntoView({ behavior: "smooth" })}
          title="Ir para o topo"
          aria-label="Ir para o topo"
          className="bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-full shadow-lg transition"
        >
          <ArrowUp size={20} />
        </button>
        <button
          type="button"
          onClick={() =>
            bottomRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "end",
            })
          }
          title="Ir para o final"
          aria-label="Ir para o final"
          className="bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-full shadow-lg transition"
        >
          <ArrowDown size={20} />
        </button>
      </div>
    </div>
  );
}
