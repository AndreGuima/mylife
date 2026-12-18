import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Eye, EyeOff } from "lucide-react";
import bankAccountsService from "../services/bankAccountsService";
import dreamsService from "../services/dreamsService";
import investmentsService from "../services/investmentsService";
import investmentTypesService from "../services/investmentTypesService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import { buildPreviousAccountValuesByLastChange } from "../utils/patrimonyComparison";
import { buildInvestmentTypeAccounts } from "../utils/investmentPatrimony";

function formatCurrencyInput(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";

  const numberValue = Number(digits) / 100;
  return numberValue.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseCurrencyInput(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return 0;
  return Number(digits) / 100;
}

const PATRIMONY_SHOW_VALUES_KEY = "patrimony_show_values";

function formatMoney(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Patrimony() {
  const [accounts, setAccounts] = useState([]);
  const [dreams, setDreams] = useState([]);
  const [investments, setInvestments] = useState([]);
  const [investmentTypes, setInvestmentTypes] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingValueId, setUpdatingValueId] = useState(null);
  const [updatingValueInput, setUpdatingValueInput] = useState("");
  const [savingValueId, setSavingValueId] = useState(null);
  const [showValues, setShowValues] = useState(() => {
    const stored = localStorage.getItem(PATRIMONY_SHOW_VALUES_KEY);
    if (stored === null) return true;
    return stored === "true";
  });

  const [filters, setFilters] = useState({
    name: "",
    objectiveDreamId: "",
    totalValue: "",
  });

  async function loadSnapshots() {
    try {
      const snapshotsData = await bankAccountsService.snapshots(7);
      setSnapshots(Array.isArray(snapshotsData) ? snapshotsData : []);
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao carregar snapshots"));
    }
  }

  // Contas dinâmicas: falha aqui não impede a tela de mostrar as contas.
  async function loadInvestments() {
    try {
      const [investmentsData, typesData] = await Promise.all([
        investmentsService.list(),
        investmentTypesService.list(),
      ]);
      setInvestments(Array.isArray(investmentsData) ? investmentsData : []);
      setInvestmentTypes(Array.isArray(typesData) ? typesData : []);
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao carregar investimentos"));
    }
  }

  useEffect(() => {
    async function loadData() {
      try {
        const [accountsData, dreamsData] = await Promise.all([
          bankAccountsService.list(),
          dreamsService.list(),
        ]);
        setAccounts(Array.isArray(accountsData) ? accountsData : []);
        setDreams(Array.isArray(dreamsData) ? dreamsData : []);
        await Promise.all([loadSnapshots(), loadInvestments()]);
      } catch (err) {
        notify.error(getApiErrorMessage(err, "Erro ao carregar patrimônio"));
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  useEffect(() => {
    localStorage.setItem(PATRIMONY_SHOW_VALUES_KEY, String(showValues));
  }, [showValues]);

  const totalAccounts = useMemo(
    () =>
      accounts.reduce(
        (acc, account) => acc + Number(account.total_value || 0),
        0,
      ),
    [accounts],
  );

  const investmentAccounts = useMemo(
    () => buildInvestmentTypeAccounts(investments, investmentTypes),
    [investments, investmentTypes],
  );

  const totalInvestments = useMemo(
    () =>
      investmentAccounts.reduce(
        (acc, account) => acc + Number(account.total_value || 0),
        0,
      ),
    [investmentAccounts],
  );

  const totalPatrimony = totalAccounts + totalInvestments;

  const maskedMoney = "R$ •••••";

  const accountsWithPreviousValue = useMemo(() => {
    const previousValuesByAccount =
      buildPreviousAccountValuesByLastChange(snapshots);

    return accounts.map((account) => ({
      ...account,
      previous_total_value: previousValuesByAccount.get(account.id) ?? null,
    }));
  }, [accounts, snapshots]);

  const filteredAccounts = useMemo(() => {
    const normalizedName = filters.name.trim().toLowerCase();
    const objectiveDreamId = Number(filters.objectiveDreamId);
    const minValue = parseCurrencyInput(filters.totalValue);

    return accountsWithPreviousValue.filter((account) => {
      const matchesName = normalizedName
        ? String(account.name || "")
            .toLowerCase()
            .includes(normalizedName)
        : true;
      const matchesObjective = objectiveDreamId
        ? account.objective_dream_id === objectiveDreamId
        : true;
      const matchesValue =
        Number.isFinite(minValue) && filters.totalValue !== ""
          ? Number(account.total_value || 0) >= minValue
          : true;

      return matchesName && matchesObjective && matchesValue;
    });
  }, [accountsWithPreviousValue, filters]);

  // Contas dinâmicas não têm objetivo: somem quando esse filtro está ativo.
  const filteredInvestmentAccounts = useMemo(() => {
    if (filters.objectiveDreamId) return [];
    const normalizedName = filters.name.trim().toLowerCase();
    const minValue = parseCurrencyInput(filters.totalValue);

    return investmentAccounts.filter((account) => {
      const matchesName = normalizedName
        ? String(account.name || "")
            .toLowerCase()
            .includes(normalizedName)
        : true;
      const matchesValue =
        filters.totalValue !== "" ? account.total_value >= minValue : true;
      return matchesName && matchesValue;
    });
  }, [investmentAccounts, filters]);

  function startUpdateValue(account) {
    setUpdatingValueId(account.id);
    setUpdatingValueInput(
      formatCurrencyInput(String(account.total_value || "")),
    );
  }

  function cancelUpdateValue() {
    setUpdatingValueId(null);
    setUpdatingValueInput("");
  }

  async function handleUpdateValue(accountId) {
    const totalValue = parseCurrencyInput(updatingValueInput);

    if (!Number.isFinite(totalValue) || totalValue < 0) {
      notify.error("Informe um valor total válido");
      return;
    }

    setSavingValueId(accountId);
    try {
      const updated = await bankAccountsService.update(accountId, {
        total_value: totalValue,
      });
      setAccounts((prev) =>
        prev.map((item) => (item.id === accountId ? updated : item)),
      );
      notify.success("Valor atualizado");
      cancelUpdateValue();
      await loadSnapshots();
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao atualizar valor"));
    } finally {
      setSavingValueId(null);
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold">Patrimônio</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowValues((prev) => !prev)}
            className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition inline-flex items-center gap-2"
            aria-label={showValues ? "Ocultar valores" : "Mostrar valores"}
            title={showValues ? "Ocultar valores" : "Mostrar valores"}
          >
            {showValues ? <EyeOff size={18} /> : <Eye size={18} />}
            <span className="hidden sm:inline">
              {showValues ? "Ocultar valores" : "Mostrar valores"}
            </span>
          </button>
          <Link
            to="/finances"
            className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
          >
            Voltar para Finanças
          </Link>
        </div>
      </div>

      <p className="themed-muted mb-6">
        Acompanhe seus ativos, passivos e evolução patrimonial.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        <div className="themed-card themed-border border rounded-xl p-5">
          <h2 className="font-semibold mb-1">Patrimônio Total</h2>
          <p className="text-2xl font-bold">
            {showValues ? formatMoney(totalPatrimony) : maskedMoney}
          </p>
          <p className="themed-muted text-sm mt-1">Contas + investimentos</p>
        </div>

        <div className="themed-card themed-border border rounded-xl p-5">
          <h2 className="font-semibold mb-1">Total em Contas</h2>
          <p className="text-2xl font-bold">
            {showValues ? formatMoney(totalAccounts) : maskedMoney}
          </p>
          <p className="themed-muted text-sm mt-1">
            {accounts.length} conta(s) cadastrada(s)
          </p>
        </div>

        <Link
          to="/finances/investments"
          className="themed-card themed-border border rounded-xl p-5 hover:shadow-md transition block"
        >
          <h2 className="font-semibold mb-1">Total em Investimentos</h2>
          <p className="text-2xl font-bold">
            {showValues ? formatMoney(totalInvestments) : maskedMoney}
          </p>
          <p className="themed-muted text-sm mt-1">
            {investmentAccounts.length} tipo(s) · valor de mercado
          </p>
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          to="/dreams/goals"
          className="themed-card themed-border border rounded-xl p-5 hover:shadow-md transition block"
        >
          <h2 className="font-semibold mb-1">Objetivos Disponíveis</h2>
          <p className="text-2xl font-bold">{dreams.length}</p>
          <p className="themed-muted text-sm mt-1">Sonhos para vincular</p>
        </Link>

        <Link
          to="/finances/patrimony/accounts"
          className="themed-card themed-border border rounded-xl p-5 hover:shadow-md transition block"
        >
          <h2 className="font-semibold mb-1">Contas Bancárias</h2>
          <p className="text-2xl font-bold">Abrir</p>
          <p className="themed-muted text-sm mt-1">
            Cadastre e gerencie contas.
          </p>
        </Link>

        <Link
          to="/finances/patrimony/dashboards"
          className="themed-card themed-border border rounded-xl p-5 hover:shadow-md transition block"
        >
          <h2 className="font-semibold mb-1">Dashboards</h2>
          <p className="text-2xl font-bold">Abrir</p>
          <p className="themed-muted text-sm mt-1">
            Visualize os painéis do patrimônio.
          </p>
        </Link>
      </div>

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <h2 className="text-xl font-semibold mb-4">Filtrar Contas</h2>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            className="themed-input rounded px-3 py-2"
            placeholder="Banco XYZ"
            autoComplete="off"
            name="bank-account-name-filter"
            value={filters.name}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, name: e.target.value }))
            }
          />

          <select
            className="themed-input rounded px-3 py-2"
            value={filters.objectiveDreamId}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                objectiveDreamId: e.target.value,
              }))
            }
          >
            <option value="">Todos os objetivos</option>
            {dreams.map((dream) => (
              <option key={dream.id} value={dream.id}>
                {dream.title}
              </option>
            ))}
          </select>

          <input
            type="text"
            inputMode="decimal"
            className="themed-input rounded px-3 py-2"
            placeholder="Valor mínimo"
            value={filters.totalValue}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                totalValue: formatCurrencyInput(e.target.value),
              }))
            }
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                setFilters({
                  name: "",
                  objectiveDreamId: "",
                  totalValue: "",
                })
              }
              className="themed-card themed-border border px-4 py-2 rounded hover:opacity-90"
            >
              Limpar filtros
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <h2 className="text-xl font-semibold mb-4">Contas Bancárias</h2>

        {loading ? (
          <p className="themed-muted">Carregando contas...</p>
        ) : filteredAccounts.length === 0 ? (
          <p className="themed-muted">
            Nenhuma conta encontrada para os filtros informados.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAccounts.map((account) => {
              const isUpdatingValue = updatingValueId === account.id;
              const isSavingValue = savingValueId === account.id;

              return (
                <div
                  key={account.id}
                  className="themed-card themed-border border rounded-xl p-4"
                >
                  <h3 className="text-lg font-semibold">{account.name}</h3>
                  <p className="themed-muted text-sm mt-1">
                    Objetivo: {account.objective_dream_title}
                  </p>
                  <p className="themed-muted text-sm mt-1">
                    Proventos:{" "}
                    {account.allow_investment_income
                      ? "Habilitado"
                      : "Desabilitado"}
                  </p>
                  <p className="themed-muted text-sm mt-1">
                    Despesas:{" "}
                    {account.allow_payments ? "Permitido" : "Bloqueado"}
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xl font-bold mt-2 flex items-center gap-2">
                      {showValues
                        ? Number(account.total_value).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })
                        : maskedMoney}
                      {showValues && account.previous_total_value != null && (
                        <span className="inline-flex items-center gap-1 text-sm">
                          {(() => {
                            const currentValue = Number(
                              account.total_value || 0,
                            );
                            const previousValue = Number(
                              account.previous_total_value || 0,
                            );
                            const diffValue = currentValue - previousValue;
                            const formattedDiff = `${diffValue > 0 ? "+" : ""}${diffValue.toLocaleString(
                              "pt-BR",
                              {
                                style: "currency",
                                currency: "BRL",
                              },
                            )}`;

                            return (
                              <>
                                {currentValue > previousValue ? (
                                  <ArrowUp className="h-4 w-4 text-emerald-600" />
                                ) : currentValue < previousValue ? (
                                  <ArrowDown className="h-4 w-4 text-rose-600" />
                                ) : null}
                                <span
                                  className={
                                    currentValue > previousValue
                                      ? "text-emerald-600"
                                      : currentValue < previousValue
                                        ? "text-rose-600"
                                        : ""
                                  }
                                >
                                  {formattedDiff}
                                </span>
                              </>
                            );
                          })()}
                        </span>
                      )}
                    </p>

                    {!isUpdatingValue && (
                      <div className="mt-2 flex justify-end sm:mt-0">
                        <button
                          type="button"
                          onClick={() => startUpdateValue(account)}
                          className="themed-link hover:underline text-sm min-h-10 w-full text-left sm:w-auto sm:px-2 sm:text-right"
                        >
                          Atualizar Valor
                        </button>
                      </div>
                    )}
                  </div>

                  {isUpdatingValue && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleUpdateValue(account.id);
                      }}
                      className="mt-3 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        className="themed-input rounded px-3 py-2 w-full"
                        placeholder="Novo valor"
                        value={updatingValueInput}
                        onChange={(e) =>
                          setUpdatingValueInput(
                            formatCurrencyInput(e.target.value),
                          )
                        }
                      />
                      <button
                        type="submit"
                        disabled={isSavingValue}
                        className="bg-blue-600 text-white px-3 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
                      >
                        {isSavingValue ? "Salvando..." : "Salvar"}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingValue}
                        onClick={cancelUpdateValue}
                        className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-8">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-xl font-semibold">Investimentos por Tipo</h2>
            <p className="themed-muted text-sm">
              Contas dinâmicas calculadas a partir da carteira em Investimentos
              (quantidade × cotação atual).
            </p>
          </div>
          <Link
            to="/finances/investments/types"
            className="themed-link hover:underline text-sm"
          >
            Gerenciar tipos
          </Link>
        </div>

        {loading ? (
          <p className="themed-muted">Carregando investimentos...</p>
        ) : investmentAccounts.length === 0 ? (
          <p className="themed-muted">
            Nenhum investimento cadastrado.{" "}
            <Link to="/finances/investments" className="themed-link underline">
              Cadastrar investimentos
            </Link>
          </p>
        ) : filteredInvestmentAccounts.length === 0 ? (
          <p className="themed-muted">
            {filters.objectiveDreamId
              ? "Investimentos não são vinculados a objetivos."
              : "Nenhum tipo de investimento encontrado para os filtros informados."}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredInvestmentAccounts.map((account) => {
              const lastUpdate = formatDateTime(account.last_price_update);
              const resultClass =
                account.result > 0
                  ? "text-emerald-600"
                  : account.result < 0
                    ? "text-rose-600"
                    : "";

              return (
                <div
                  key={account.id}
                  className="themed-card themed-border border rounded-xl p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-lg font-semibold">{account.name}</h3>
                    <span className="text-xs rounded-full px-2 py-0.5 bg-blue-500/15 text-blue-500 whitespace-nowrap">
                      Dinâmica
                    </span>
                  </div>
                  <p className="themed-muted text-sm mt-1">
                    {account.assets_count} ativo(s) na carteira
                  </p>
                  <p className="themed-muted text-sm mt-1">
                    {lastUpdate
                      ? `Cotação atualizada em ${lastUpdate}`
                      : "Aguardando sincronização de cotação"}
                    {account.unpriced_count > 0 &&
                      ` · ${account.unpriced_count} sem cotação (usando preço médio)`}
                  </p>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xl font-bold mt-2 flex items-center gap-2">
                      {showValues
                        ? formatMoney(account.total_value)
                        : maskedMoney}
                      {showValues && account.result !== 0 && (
                        <span
                          className={`inline-flex items-center gap-1 text-sm ${resultClass}`}
                          title={`Investido: ${formatMoney(account.invested_value)}`}
                        >
                          {account.result > 0 ? (
                            <ArrowUp className="h-4 w-4" />
                          ) : (
                            <ArrowDown className="h-4 w-4" />
                          )}
                          {`${account.result > 0 ? "+" : ""}${formatMoney(account.result)}`}
                          {account.result_percentage != null &&
                            ` (${account.result_percentage.toLocaleString(
                              "pt-BR",
                              { maximumFractionDigits: 2 },
                            )}%)`}
                        </span>
                      )}
                    </p>

                    <div className="mt-2 flex justify-end sm:mt-0">
                      <Link
                        to={`/finances/investments?tipo=${account.investment_type_id}`}
                        className="themed-link hover:underline text-sm min-h-10 inline-flex items-center sm:px-2"
                      >
                        Ver investimentos
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
