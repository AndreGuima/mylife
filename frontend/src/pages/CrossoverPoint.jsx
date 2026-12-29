import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  buildCrossoverProjection,
  calculateCrossoverPoint,
  simulateContributionScenario,
  sumSelectedAccounts,
} from "../utils/crossoverPoint";
import bankAccountsService from "../services/bankAccountsService";
import investmentsService from "../services/investmentsService";
import investmentTypesService from "../services/investmentTypesService";
import { buildInvestmentTypeAccounts } from "../utils/investmentPatrimony";
import investmentContributionsService from "../services/investmentContributionsService";
import preferencesService from "../services/preferencesService";
import { contributionTotalsForMonth } from "../utils/investmentContributions";

const STORAGE_KEY = "mylife.crossoverPoint.inputs";
// Entradas também ficam no servidor para o Daily Digest calcular o ponto.
const PREFERENCE_CATEGORY = "crossover_point";
const SERVER_SAVE_DELAY_MS = 800;

const DEFAULT_INPUTS = {
  currentAge: 34,
  retirementAge: 60,
  monthlySpending: 4000,
  otherMonthlyIncome: 0,
  withdrawalRate: 5,
  withdrawalTax: 5,
  realReturn: 7.5,
  currentInvested: 60000,
  // "accounts": soma as contas marcadas; "manual": usa o valor digitado.
  investedSource: "accounts",
  selectedAccountIds: [],
  // "calendar": aporte agendado no mês; "manual": usa o valor simulado.
  contributionSource: "calendar",
  manualContribution: "",
};

const FIELDS = [
  { key: "currentAge", label: "Sua idade hoje", suffix: "anos", step: 1 },
  {
    key: "retirementAge",
    label: 'Idade que quer se "aposentar"',
    suffix: "anos",
    step: 1,
  },
  {
    key: "monthlySpending",
    label: "Quanto quer gastar por mês (em reais de hoje)",
    prefix: "R$",
    step: 100,
  },
  {
    key: "otherMonthlyIncome",
    label: "Renda de outras fontes por mês (INSS, aluguel...)",
    prefix: "R$",
    step: 100,
  },
  {
    key: "withdrawalRate",
    label: "Taxa de retirada (ao ano)",
    suffix: "%",
    step: 0.1,
  },
  {
    key: "withdrawalTax",
    label: "Imposto efetivo na retirada (IR na venda dos ativos)",
    suffix: "%",
    step: 0.5,
  },
  {
    key: "realReturn",
    label: "Rentabilidade acima da inflação (ao ano)",
    suffix: "%",
    step: 0.1,
  },
];

function normalizeInputs(saved) {
  if (!saved) return DEFAULT_INPUTS;
  // Campo de uma versão antiga; o valor simulado fica em manualContribution.
  // eslint-disable-next-line no-unused-vars
  const { plannedContribution, ...rest } = saved;
  // Versão anterior salvava só o id numérico da conta bancária.
  const selectedAccountIds = (rest.selectedAccountIds || []).map((id) =>
    typeof id === "number" ? `bank-${id}` : id,
  );
  return { ...DEFAULT_INPUTS, ...rest, selectedAccountIds };
}

function readSavedInputs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function loadInputs() {
  return normalizeInputs(readSavedInputs());
}

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

function formatPercent(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatDuration(duration, retirementAge) {
  if (duration.perpetual) {
    return "Para sempre";
  }
  if (duration.exceedsMaxYears) {
    return `Mais de ${duration.years} anos`;
  }
  const years = Math.floor(duration.years);
  return `≈ ${years} anos (até os ${Number(retirementAge) + years})`;
}

function formatMonths(totalMonths) {
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const parts = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? "ano" : "anos"}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? "mês" : "meses"}`);
  return parts.length > 0 ? parts.join(" e ") : "agora";
}

function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthYear(monthsFromNow) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + monthsFromNow);
  return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function ContributionScenario({ scenario, currentAge, retirementAge }) {
  if (!scenario) {
    return null;
  }

  const { contribution, crossoverMonth, reachedBeforeRetirement } = scenario;
  const ageAt = (month) => Number(currentAge) + Math.floor(month / 12);
  const aporte =
    contribution > 0
      ? `Aportando ${formatCurrency(contribution)} por mês`
      : "Sem novos aportes";

  if (crossoverMonth === null) {
    return (
      <div className="mt-2 rounded-lg p-3 text-sm bg-amber-50 text-amber-900">
        {aporte}, você não chega ao patrimônio necessário em 100 anos. Aumente o
        aporte ou revise os demais dados.
      </div>
    );
  }

  if (crossoverMonth === 0) {
    return (
      <div className="mt-2 rounded-lg p-3 text-sm bg-green-50 text-green-900">
        Você já está no ponto de virada hoje — não precisa aportar mais nada.
      </div>
    );
  }

  if (reachedBeforeRetirement) {
    return (
      <div className="mt-2 rounded-lg p-3 text-sm bg-green-50 text-green-900">
        {aporte}, você chega ao ponto de virada em{" "}
        <strong>{formatMonthYear(crossoverMonth)}</strong> (daqui a{" "}
        {formatMonths(crossoverMonth)}, aos {ageAt(crossoverMonth)} anos). A
        partir daí pode parar de aportar: só os juros levam o patrimônio até o
        necessário aos {retirementAge} anos.
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-lg p-3 text-sm bg-amber-50 text-amber-900">
      {aporte}, você não chega ao ponto de virada antes dos {retirementAge}{" "}
      anos. Mantendo esse aporte, o patrimônio necessário só seria atingido em{" "}
      <strong>{formatMonthYear(crossoverMonth)}</strong> (daqui a{" "}
      {formatMonths(crossoverMonth)}, aos {ageAt(crossoverMonth)} anos).
    </div>
  );
}

function DurationNote({
  duration,
  withdrawalRate,
  realReturn,
  annualWithdrawal,
  requiredPatrimony,
  retirementAge,
}) {
  const maxRate = formatPercent(duration.maxSustainableRate);
  const rate = formatPercent(Number(withdrawalRate) / 100);
  const yieldValue = formatCurrency(
    (requiredPatrimony * Number(realReturn)) / 100,
  );

  if (annualWithdrawal <= 0) {
    return null;
  }

  if (duration.perpetual) {
    return (
      <div className="mt-2 rounded-lg p-3 text-sm bg-green-50 text-green-900">
        Retirando {rate} ao ano ({formatCurrency(annualWithdrawal)}), você tira
        menos do que o patrimônio rende (~{yieldValue} no ano), então ele não
        diminui. A taxa de retirada máxima para o patrimônio durar para sempre,
        com {formatPercent(Number(realReturn) / 100)} de rentabilidade, é de{" "}
        <strong>{maxRate}</strong>.
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-lg p-3 text-sm bg-amber-50 text-amber-900">
      Retirando {rate} ao ano ({formatCurrency(annualWithdrawal)}), você tira
      mais do que o patrimônio rende (~{yieldValue} no ano), e ele vai
      encolhendo
      {duration.exceedsMaxYears
        ? " devagar, durando mais de 100 anos."
        : ` até acabar por volta dos ${
            Number(retirementAge) + Math.floor(duration.years)
          } anos.`}{" "}
      Uma taxa maior pede um patrimônio menor, mas com mais risco de acabar.
      Para durar para sempre, a taxa precisa ficar em até{" "}
      <strong>{maxRate}</strong>.
    </div>
  );
}

function ResultRow({ label, value, highlight = false }) {
  return (
    <div
      className={`flex items-center justify-between gap-4 py-2 px-3 rounded ${
        highlight ? "bg-green-100 text-green-900 font-semibold" : ""
      }`}
    >
      <span className={highlight ? "" : "themed-muted"}>{label}</span>
      <span className="font-semibold text-right whitespace-nowrap">
        {value}
      </span>
    </div>
  );
}

function ProjectionChart({ rows, showContributions }) {
  if (rows.length < 2) {
    return null;
  }

  const width = 640;
  const height = 240;
  const pad = { top: 16, right: 16, bottom: 28, left: 72 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const maxY = Math.max(
    ...rows.map((r) =>
      Math.max(
        r.invested,
        r.crossoverAtAge,
        showContributions ? r.withContributions : 0,
      ),
    ),
    1,
  );
  const x = (i) => pad.left + (i / (rows.length - 1)) * innerW;
  const y = (v) => pad.top + innerH - (v / maxY) * innerH;
  const path = (key) =>
    rows.map((r, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(r[key])}`).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxY);
  const ageStep = Math.max(1, Math.ceil(rows.length / 8));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto"
      role="img"
      aria-label="Projeção do patrimônio atual versus ponto de virada por idade"
    >
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(t)}
            y2={y(t)}
            stroke="currentColor"
            strokeOpacity="0.12"
          />
          <text
            x={pad.left - 8}
            y={y(t)}
            textAnchor="end"
            dominantBaseline="middle"
            fontSize="11"
            fill="currentColor"
            opacity="0.7"
          >
            {formatCurrency(t)}
          </text>
        </g>
      ))}
      {rows.map((r, i) =>
        i % ageStep === 0 || i === rows.length - 1 ? (
          <text
            key={r.age}
            x={x(i)}
            y={height - 8}
            textAnchor="middle"
            fontSize="11"
            fill="currentColor"
            opacity="0.7"
          >
            {r.age}
          </text>
        ) : null,
      )}
      <path
        d={path("crossoverAtAge")}
        fill="none"
        stroke="#16a34a"
        strokeWidth="2.5"
      />
      <path
        d={path("invested")}
        fill="none"
        stroke="#2563eb"
        strokeWidth="2.5"
      />
      {showContributions && (
        <path
          d={path("withContributions")}
          fill="none"
          stroke="#9333ea"
          strokeWidth="2.5"
          strokeDasharray="6 4"
        />
      )}
    </svg>
  );
}

export default function CrossoverPoint() {
  const [inputs, setInputs] = useState(loadInputs);
  // Sem nada no navegador, busca as entradas salvas no servidor antes de
  // começar a sobrescrevê-las com os valores padrão.
  const [hydrated, setHydrated] = useState(() => readSavedInputs() !== null);
  const [calendar, setCalendar] = useState({ status: "loading", items: [] });
  const [bankAccounts, setBankAccounts] = useState({
    status: "loading",
    items: [],
  });
  const [dynamicAccounts, setDynamicAccounts] = useState({
    status: "loading",
    items: [],
  });
  const monthKey = currentMonthKey();

  useEffect(() => {
    if (hydrated) return;
    let active = true;
    preferencesService
      .get(PREFERENCE_CATEGORY)
      .then((data) => {
        const saved = data?.preferences;
        if (active && saved && Object.keys(saved).length > 0) {
          setInputs(normalizeInputs(saved));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inputs));
    const timer = setTimeout(() => {
      preferencesService.update(PREFERENCE_CATEGORY, inputs).catch(() => {});
    }, SERVER_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [inputs, hydrated]);

  useEffect(() => {
    investmentContributionsService
      .list()
      .then((data) =>
        setCalendar({
          status: "ready",
          items: Array.isArray(data) ? data : [],
        }),
      )
      .catch(() => setCalendar({ status: "error", items: [] }));
  }, []);

  useEffect(() => {
    bankAccountsService
      .list()
      .then((data) =>
        setBankAccounts({
          status: "ready",
          items: Array.isArray(data) ? data : [],
        }),
      )
      .catch(() => setBankAccounts({ status: "error", items: [] }));
  }, []);

  // Contas dinâmicas: total de mercado por tipo de investimento da carteira.
  useEffect(() => {
    Promise.all([investmentsService.list(), investmentTypesService.list()])
      .then(([investmentsData, typesData]) =>
        setDynamicAccounts({
          status: "ready",
          items: buildInvestmentTypeAccounts(
            Array.isArray(investmentsData) ? investmentsData : [],
            Array.isArray(typesData) ? typesData : [],
          ),
        }),
      )
      .catch(() => setDynamicAccounts({ status: "error", items: [] }));
  }, []);

  const selectableAccounts = useMemo(
    () => [
      ...bankAccounts.items.map((account) => ({
        id: `bank-${account.id}`,
        name: account.name,
        total_value: account.total_value,
        dynamic: false,
      })),
      ...dynamicAccounts.items.map((account) => ({
        id: account.id,
        name: account.name,
        total_value: account.total_value,
        dynamic: true,
      })),
    ],
    [bankAccounts.items, dynamicAccounts.items],
  );
  const accountsLoading =
    bankAccounts.status === "loading" || dynamicAccounts.status === "loading";
  const selectedIds = inputs.selectedAccountIds || [];
  const allSelected =
    selectableAccounts.length > 0 &&
    selectableAccounts.every((account) => selectedIds.includes(account.id));

  const useAccounts = inputs.investedSource !== "manual";
  const accountsTotal = useMemo(
    () => sumSelectedAccounts(selectableAccounts, inputs.selectedAccountIds),
    [selectableAccounts, inputs.selectedAccountIds],
  );
  const currentInvested = useAccounts ? accountsTotal : inputs.currentInvested;

  const monthTotals = useMemo(
    () => contributionTotalsForMonth(calendar.items, monthKey),
    [calendar.items, monthKey],
  );
  const useCalendar = inputs.contributionSource !== "manual";
  const monthContribution = useCalendar
    ? monthTotals.newMoney
    : Math.max(Number(inputs.manualContribution) || 0, 0);
  const calcInputs = useMemo(
    () => ({
      ...inputs,
      currentInvested,
      plannedContribution: monthContribution,
    }),
    [inputs, currentInvested, monthContribution],
  );

  const result = useMemo(
    () => calculateCrossoverPoint(calcInputs),
    [calcInputs],
  );
  const projection = useMemo(
    () => buildCrossoverProjection(calcInputs),
    [calcInputs],
  );
  const scenario = useMemo(
    () => simulateContributionScenario(calcInputs),
    [calcInputs],
  );
  const hasContribution = monthContribution > 0;
  const monthLabel = formatMonthYear(0);

  const crossingAge = useMemo(() => {
    const row = projection.find((r) => r.invested >= r.crossoverAtAge);
    return row ? row.age : null;
  }, [projection]);

  function setInvestedSource(source) {
    setInputs((prev) => ({ ...prev, investedSource: source }));
  }

  function setContributionSource(source) {
    setInputs((prev) => ({
      ...prev,
      contributionSource: source,
      // Na primeira simulação, parte do valor agendado no calendário.
      manualContribution:
        source === "manual" &&
        prev.manualContribution === "" &&
        monthTotals.newMoney > 0
          ? monthTotals.newMoney
          : prev.manualContribution,
    }));
  }

  function toggleAccount(accountId) {
    setInputs((prev) => {
      const ids = prev.selectedAccountIds || [];
      return {
        ...prev,
        selectedAccountIds: ids.includes(accountId)
          ? ids.filter((id) => id !== accountId)
          : [...ids, accountId],
      };
    });
  }

  function toggleAllAccounts() {
    setInputs((prev) => ({
      ...prev,
      selectedAccountIds: allSelected
        ? []
        : selectableAccounts.map((account) => account.id),
    }));
  }

  function handleChange(key, value) {
    setInputs((prev) => ({
      ...prev,
      [key]: value === "" ? "" : Number(value),
    }));
  }

  return (
    <div className="dreams-page p-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold">Ponto de Virada</h1>
          <p className="themed-muted mt-2 max-w-3xl">
            Em vez de perseguir um número redondo como R$ 1 milhão, descubra
            quanto você precisa ter investido <strong>hoje</strong> para que, só
            com juros compostos, o patrimônio chegue ao valor que banca sua
            aposentadoria — e a partir daí parar de aportar.
          </p>
        </div>
        <Link
          to="/dreams"
          className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
        >
          Voltar
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4 h-fit">
          <section className="themed-card themed-border border rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Seus dados</h2>
              <button
                type="button"
                onClick={() =>
                  setInputs((prev) => ({
                    ...DEFAULT_INPUTS,
                    selectedAccountIds: prev.selectedAccountIds,
                  }))
                }
                className="text-sm text-blue-500 hover:underline"
              >
                Restaurar exemplo
              </button>
            </div>

            {FIELDS.map((field) => (
              <div key={field.key}>
                <label
                  htmlFor={field.key}
                  className="block text-sm font-medium mb-1"
                >
                  {field.label}
                </label>
                <div className="flex items-center gap-2">
                  {field.prefix && (
                    <span className="themed-muted text-sm">{field.prefix}</span>
                  )}
                  <input
                    id={field.key}
                    type="number"
                    step={field.step}
                    value={inputs[field.key]}
                    onChange={(e) => handleChange(field.key, e.target.value)}
                    className="w-full border themed-border rounded px-3 py-2"
                  />
                  {field.suffix && (
                    <span className="themed-muted text-sm whitespace-nowrap">
                      {field.suffix}
                    </span>
                  )}
                </div>
              </div>
            ))}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <span className="block text-sm font-medium">
                  Quanto você já tem investido hoje
                </span>
                <div className="flex text-xs rounded border themed-border overflow-hidden">
                  {[
                    ["accounts", "Somar contas"],
                    ["manual", "Informar valor"],
                  ].map(([source, label]) => (
                    <button
                      key={source}
                      type="button"
                      onClick={() => setInvestedSource(source)}
                      className={`px-2 py-1 ${
                        (source === "accounts") === useAccounts
                          ? "bg-blue-600 text-white"
                          : "themed-muted hover:opacity-80"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {useAccounts ? (
                <div className="border themed-border rounded px-3 py-2 space-y-1">
                  {accountsLoading ? (
                    <p className="themed-muted text-sm">Carregando contas...</p>
                  ) : (
                    <>
                      {bankAccounts.status === "error" && (
                        <p className="text-red-500 text-sm">
                          Não foi possível carregar as contas bancárias.
                        </p>
                      )}
                      {dynamicAccounts.status === "error" && (
                        <p className="text-red-500 text-sm">
                          Não foi possível carregar as contas dinâmicas
                          (investimentos).
                        </p>
                      )}
                      {selectableAccounts.length === 0 ? (
                        <p className="themed-muted text-sm">
                          Nenhuma conta disponível. Use &quot;Informar
                          valor&quot;.
                        </p>
                      ) : (
                        <>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={toggleAllAccounts}
                              className="text-xs text-blue-500 hover:underline"
                            >
                              {allSelected
                                ? "Limpar seleção"
                                : "Selecionar todas"}
                            </button>
                          </div>
                          {selectableAccounts.map((account) => (
                            <label
                              key={account.id}
                              className="flex items-center justify-between gap-3 text-sm cursor-pointer"
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={selectedIds.includes(account.id)}
                                  onChange={() => toggleAccount(account.id)}
                                />
                                {account.name}
                                {account.dynamic && (
                                  <span className="text-xs rounded-full px-2 py-0.5 bg-blue-500/15 text-blue-500 whitespace-nowrap">
                                    Dinâmica
                                  </span>
                                )}
                              </span>
                              <span className="themed-muted whitespace-nowrap">
                                {formatCurrency(account.total_value)}
                              </span>
                            </label>
                          ))}
                          <div className="flex items-center justify-between gap-3 text-sm font-semibold border-t themed-border pt-2 mt-2">
                            <span>Total selecionado</span>
                            <span>{formatCurrency(accountsTotal)}</span>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="themed-muted text-sm">R$</span>
                  <input
                    id="currentInvested"
                    type="number"
                    step={1000}
                    value={inputs.currentInvested}
                    onChange={(e) =>
                      handleChange("currentInvested", e.target.value)
                    }
                    className="w-full border themed-border rounded px-3 py-2"
                  />
                </div>
              )}
            </div>
          </section>

          <section className="themed-card themed-border border rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {useCalendar
                  ? "Aporte do mês (Calendário de Aportes)"
                  : "Aporte mensal (simulação)"}
              </h2>
              <div className="flex text-xs rounded border themed-border overflow-hidden">
                {[
                  ["calendar", "Usar calendário"],
                  ["manual", "Informar valor"],
                ].map(([source, label]) => {
                  const active = (source === "calendar") === useCalendar;
                  return (
                    <button
                      key={source}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setContributionSource(source)}
                      className={`px-2 py-1 ${
                        active
                          ? "bg-blue-600 text-white"
                          : "themed-muted hover:opacity-80"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {useCalendar ? (
              <p className="text-sm themed-muted">
                {calendar.status === "loading"
                  ? "Carregando a agenda..."
                  : calendar.status === "error"
                    ? "Não foi possível carregar a agenda de aportes."
                    : hasContribution
                      ? `${formatCurrency(monthContribution)} de dinheiro novo agendados para ${monthLabel}, usados para simular a data.`
                      : `Nenhum aporte de dinheiro novo agendado para ${monthLabel}. Agende no calendário ou informe um valor para simular a data.`}
                {calendar.status === "ready" &&
                  monthTotals.reallocation > 0 &&
                  ` Remanejamentos (${formatCurrency(monthTotals.reallocation)}) ficam de fora: esse dinheiro já está no seu patrimônio.`}
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <span className="themed-muted text-sm">R$</span>
                  <input
                    id="manualContribution"
                    type="number"
                    min={0}
                    step={100}
                    aria-label="Valor do aporte mensal para simulação"
                    value={inputs.manualContribution}
                    onChange={(e) =>
                      handleChange("manualContribution", e.target.value)
                    }
                    className="w-full border themed-border rounded px-3 py-2"
                  />
                  <span className="themed-muted text-sm whitespace-nowrap">
                    por mês
                  </span>
                </div>
                <p className="text-sm themed-muted">
                  Valor só para simulação: não altera o Calendário de Aportes.
                  {calendar.status === "ready" &&
                    ` Agendado para ${monthLabel}: ${formatCurrency(monthTotals.newMoney)}.`}
                </p>
              </>
            )}

            <Link
              to="/finances/investments/contributions"
              className="themed-link inline-block text-sm font-medium"
            >
              Abrir calendário →
            </Link>
          </section>
        </div>

        <section className="themed-card themed-border border rounded-xl p-5 h-fit">
          <h2 className="text-xl font-semibold mb-4">Resultado</h2>

          {!result.valid ? (
            <ul className="text-red-500 text-sm list-disc pl-5 space-y-1">
              {result.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          ) : (
            <div className="space-y-1">
              <ResultRow
                label="Renda que os investimentos precisam pagar por mês"
                value={formatCurrency(result.requiredMonthlyIncome)}
              />
              <ResultRow
                label="Gasto por ano (renda mensal × 12)"
                value={formatCurrency(result.annualSpending)}
              />
              {result.annualTax > 0 && (
                <ResultRow
                  label={`Retirada bruta por ano (com ${formatPercent(
                    Number(inputs.withdrawalTax) / 100,
                  )} de IR: +${formatCurrency(result.annualTax)})`}
                  value={formatCurrency(result.grossAnnualWithdrawal)}
                />
              )}
              <ResultRow
                label={
                  result.annualTax > 0
                    ? "Patrimônio necessário (retirada bruta ÷ taxa de retirada)"
                    : "Patrimônio necessário (gasto anual ÷ taxa de retirada)"
                }
                value={formatCurrency(result.requiredPatrimony)}
              />
              <ResultRow
                label="Anos até a aposentadoria"
                value={`${result.yearsToRetirement} anos`}
              />
              <ResultRow
                highlight
                label="Seu ponto de virada: quanto ter investido hoje"
                value={formatCurrency(result.crossoverPoint)}
              />
              <ResultRow
                label="Quanto do caminho você já fez"
                value={formatPercent(result.progress)}
              />
              <div className="px-3 pb-2">
                <div className="h-2 rounded bg-gray-200 overflow-hidden">
                  <div
                    className="h-full bg-green-500"
                    style={{
                      width: `${Math.min(result.progress, 1) * 100}%`,
                    }}
                  />
                </div>
              </div>
              <ResultRow
                label="Quanto falta para chegar ao ponto hoje"
                value={formatCurrency(result.remainingToCrossover)}
              />
              <ResultRow
                label="Ou: aporte mensal até a aposentadoria para chegar à meta"
                value={formatCurrency(result.monthlyContribution)}
              />
              {hasContribution && (
                <>
                  <ResultRow
                    highlight={scenario?.reachedBeforeRetirement}
                    label={`Com o aporte ${useCalendar ? "do mês" : "simulado"}, você chega ao ponto de virada em`}
                    value={
                      scenario?.crossoverMonth == null
                        ? "Não chega"
                        : scenario.crossoverMonth === 0
                          ? "Já chegou"
                          : formatMonthYear(scenario.crossoverMonth)
                    }
                  />
                  <ContributionScenario
                    scenario={scenario}
                    currentAge={inputs.currentAge}
                    retirementAge={inputs.retirementAge}
                  />
                </>
              )}
              <ResultRow
                label="Quanto tempo o patrimônio aguenta na aposentadoria"
                value={formatDuration(result.duration, inputs.retirementAge)}
              />

              <DurationNote
                duration={result.duration}
                withdrawalRate={inputs.withdrawalRate}
                realReturn={inputs.realReturn}
                annualWithdrawal={result.grossAnnualWithdrawal}
                requiredPatrimony={result.requiredPatrimony}
                retirementAge={inputs.retirementAge}
              />

              <div
                className={`mt-4 rounded-lg p-4 text-sm ${
                  result.reached
                    ? "bg-green-50 text-green-900"
                    : "bg-blue-50 text-blue-900"
                }`}
              >
                {result.reached ? (
                  <>
                    <strong>Você já passou do ponto de virada!</strong> Mesmo
                    sem novos aportes, seus {formatCurrency(currentInvested)}{" "}
                    devem virar cerca de{" "}
                    {formatCurrency(result.projectedWithoutContributions)} aos{" "}
                    {inputs.retirementAge} anos. Você pode direcionar mais
                    recursos para o presente sem comprometer o futuro.
                  </>
                ) : (
                  <>
                    Sem novos aportes, seu patrimônio atual chegaria a{" "}
                    {formatCurrency(result.projectedWithoutContributions)} aos{" "}
                    {inputs.retirementAge} anos.
                    {crossingAge === null &&
                      " Para virar o jogo, é preciso aportar a diferença acima."}
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {result.valid && projection.length > 1 && (
        <section className="themed-card themed-border border rounded-xl p-5 mt-6">
          <h2 className="text-xl font-semibold mb-1">Projeção por idade</h2>
          <p className="themed-muted text-sm mb-4">
            A linha verde mostra quanto você precisaria ter em cada idade para
            estar no ponto de virada; a azul, seu patrimônio atual crescendo sem
            novos aportes; a roxa tracejada, o patrimônio com o aporte{" "}
            {useCalendar
              ? "do mês agendado no Calendário de Aportes"
              : "mensal que você informou para simular"}
            . Quando uma delas passa da verde, você virou o jogo.
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm mb-2">
            <span className="flex items-center gap-2">
              <span className="inline-block w-4 h-1 rounded bg-green-600" />
              Ponto de virada na idade
            </span>
            <span className="flex items-center gap-2">
              <span className="inline-block w-4 h-1 rounded bg-blue-600" />
              Patrimônio atual sem aportes
            </span>
            {hasContribution && (
              <span className="flex items-center gap-2">
                <span className="inline-block w-4 h-1 rounded bg-purple-600" />
                Com aporte de {formatCurrency(monthContribution)}/mês
              </span>
            )}
          </div>
          <ProjectionChart
            rows={projection}
            showContributions={hasContribution}
          />
        </section>
      )}

      <section className="themed-card themed-border border rounded-xl p-5 mt-6 text-sm space-y-2">
        <h2 className="text-xl font-semibold mb-2">Como interpretar</h2>
        <p>
          <strong>Taxa de retirada:</strong> que fatia do patrimônio o seu gasto
          anual representa. Ela não muda quanto você gasta (isso é o gasto
          mensal), e sim de quanto patrimônio você precisa: taxa maior pede um
          patrimônio menor, mas com mais risco de ele acabar. Cerca de 5% a.a. é
          uma referência para o cenário brasileiro (nos EUA, a famosa "regra dos
          4%").
        </p>
        <p>
          <strong>Imposto na retirada:</strong> ao vender ativos para se
          sustentar, parte do valor vai para o IR (sobre o ganho). Como nem tudo
          que você vende é lucro, o imposto efetivo sobre a retirada costuma
          ficar bem abaixo da alíquota — algo como 5%. Para sobrar o gasto
          desejado, é preciso retirar mais, e isso aumenta o patrimônio
          necessário.
        </p>
        <p>
          <strong>Rentabilidade acima da inflação:</strong> o retorno real. Como
          tudo é calculado em reais de hoje, os valores já consideram a perda de
          poder de compra.
        </p>
        <p>
          <strong>Quanto mais cedo, menor o esforço:</strong> o ponto de virada
          aumenta a cada ano que passa, porque os juros têm menos tempo para
          trabalhar.
        </p>
        <p className="themed-muted">
          ⚠️ Os cálculos são uma base, não uma certeza. Manter um retorno real
          constante como 7,5% a.a. por décadas é um desafio — vale simular
          cenários mais conservadores.
        </p>
      </section>
    </div>
  );
}
