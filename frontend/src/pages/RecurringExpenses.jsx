import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import bankAccountsService from "../services/bankAccountsService";
import expenseCategoriesService from "../services/expenseCategoriesService";
import recurringExpensesService from "../services/recurringExpensesService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import { sumActiveRecurringExpenses } from "../utils/costOfLiving";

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

function toDateInputValue(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR");
}

function currentMonthKey() {
  return toDateInputValue(new Date()).slice(0, 7);
}

function getDefaultLaunchDate(dueDay) {
  const today = new Date();
  if (!dueDay) return toDateInputValue(today);
  const lastDay = new Date(
    today.getFullYear(),
    today.getMonth() + 1,
    0,
  ).getDate();
  return toDateInputValue(
    new Date(today.getFullYear(), today.getMonth(), Math.min(dueDay, lastDay)),
  );
}

function getInitialForm() {
  return {
    description: "",
    value: "",
    categoryId: "",
    dueDay: "",
    startDate: toDateInputValue(new Date()),
  };
}

export default function RecurringExpenses() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(getInitialForm);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [launchItem, setLaunchItem] = useState(null);
  const [launchForm, setLaunchForm] = useState({
    accountId: "",
    launchDate: "",
    value: "",
  });
  const [launching, setLaunching] = useState(false);
  const thisMonth = currentMonthKey();

  const monthlyTotal = useMemo(
    () => sumActiveRecurringExpenses(items),
    [items],
  );
  const activeCount = useMemo(
    () => items.filter((item) => item.is_active).length,
    [items],
  );

  useEffect(() => {
    async function load() {
      try {
        const [recurringData, categoriesData] = await Promise.all([
          recurringExpensesService.list(),
          expenseCategoriesService.list(),
        ]);
        setItems(Array.isArray(recurringData) ? recurringData : []);
        setCategories(Array.isArray(categoriesData) ? categoriesData : []);
      } catch (err) {
        notify.error(
          getApiErrorMessage(err, "Erro ao carregar despesas recorrentes"),
        );
      }
    }
    load();
  }, []);

  useEffect(() => {
    bankAccountsService
      .list({ allow_payments: true })
      .then((data) => setAccounts(Array.isArray(data) ? data : []))
      .catch((err) =>
        notify.error(getApiErrorMessage(err, "Erro ao carregar contas")),
      );
  }, []);

  async function reloadItems() {
    try {
      const data = await recurringExpensesService.list();
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      notify.error(
        getApiErrorMessage(err, "Erro ao carregar despesas recorrentes"),
      );
    }
  }

  function openLaunch(item) {
    setLaunchItem(item);
    setLaunchForm({
      accountId: "",
      launchDate: getDefaultLaunchDate(item.due_day),
      value: formatCurrencyInput(Math.round(Number(item.value || 0) * 100)),
    });
  }

  function closeLaunch() {
    setLaunchItem(null);
  }

  async function handleLaunch(e) {
    e.preventDefault();
    if (!launchItem) return;
    const value = parseCurrencyInput(launchForm.value);

    if (!launchForm.accountId) {
      notify.error("Selecione a conta bancária que será debitada");
      return;
    }
    if (!launchForm.launchDate) {
      notify.error("Informe a data do lançamento");
      return;
    }
    if (value <= 0) {
      notify.error("Informe um valor maior que zero");
      return;
    }
    if (
      (launchItem.launched_months || []).includes(
        launchForm.launchDate.slice(0, 7),
      )
    ) {
      notify.error("Esta despesa recorrente já foi lançada neste mês");
      return;
    }

    setLaunching(true);
    try {
      await recurringExpensesService.launch(launchItem.id, {
        bank_account_id: Number(launchForm.accountId),
        launch_date: launchForm.launchDate,
        value: value.toFixed(2),
      });
      const account = accounts.find(
        (current) => String(current.id) === launchForm.accountId,
      );
      notify.success(
        `${formatCurrency(value)} debitado${account ? ` de ${account.name}` : ""}`,
      );
      closeLaunch();
      await reloadItems();
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao lançar despesa"));
    } finally {
      setLaunching(false);
    }
  }

  function resetForm() {
    setForm(getInitialForm());
    setEditingId(null);
  }

  function upsertItem(saved) {
    setItems((prev) => {
      const exists = prev.some((item) => item.id === saved.id);
      return exists
        ? prev.map((item) => (item.id === saved.id ? saved : item))
        : [saved, ...prev];
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const description = form.description.trim();
    const value = parseCurrencyInput(form.value);
    const dueDay = form.dueDay === "" ? null : Number(form.dueDay);

    if (!description) {
      notify.error("Informe a descrição");
      return;
    }
    if (value <= 0) {
      notify.error("Informe um valor maior que zero");
      return;
    }
    if (!form.categoryId) {
      notify.error("Selecione a categoria");
      return;
    }
    if (!form.startDate) {
      notify.error("Informe a data de início");
      return;
    }
    if (
      dueDay !== null &&
      (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)
    ) {
      notify.error("O dia de vencimento deve estar entre 1 e 31");
      return;
    }

    const payload = {
      description,
      value: value.toFixed(2),
      expense_category_id: Number(form.categoryId),
      due_day: dueDay,
      start_date: form.startDate,
    };

    setSaving(true);
    try {
      if (editingId) {
        upsertItem(await recurringExpensesService.update(editingId, payload));
        notify.success("Despesa recorrente atualizada");
      } else {
        upsertItem(await recurringExpensesService.create(payload));
        notify.success("Despesa recorrente cadastrada");
      }
      resetForm();
    } catch (err) {
      notify.error(
        getApiErrorMessage(err, "Erro ao salvar despesa recorrente"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startEdit(item) {
    setEditingId(item.id);
    setForm({
      description: item.description || "",
      value: formatCurrencyInput(Math.round(Number(item.value || 0) * 100)),
      categoryId: String(item.expense_category_id || ""),
      dueDay: item.due_day ? String(item.due_day) : "",
      startDate: item.start_date || toDateInputValue(new Date()),
    });
  }

  async function handleToggleActive(item) {
    setBusyId(item.id);
    try {
      upsertItem(
        await recurringExpensesService.update(item.id, {
          is_active: !item.is_active,
        }),
      );
      notify.success(item.is_active ? "Despesa pausada" : "Despesa reativada");
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao atualizar status"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(item) {
    if (!window.confirm(`Remover a despesa recorrente "${item.description}"?`))
      return;
    setBusyId(item.id);
    try {
      await recurringExpensesService.remove(item.id);
      setItems((prev) => prev.filter((current) => current.id !== item.id));
      if (editingId === item.id) resetForm();
      notify.success("Despesa recorrente removida");
    } catch (err) {
      notify.error(
        getApiErrorMessage(err, "Erro ao remover despesa recorrente"),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6 gap-3">
        <h1 className="text-3xl font-bold">Despesas Recorrentes</h1>
        <Link
          to="/finances/expenses"
          className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
        >
          Voltar para Despesas
        </Link>
      </div>

      <p className="themed-muted mb-6">
        Cadastre contas fixas mensais e sem data para acabar, como condomínio,
        internet ou plano de saúde. Elas entram no custo médio de vida dos
        dashboards. Quando pagar, use “Lançar no mês” para debitar o valor de
        uma conta bancária.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="themed-card themed-border border rounded-xl p-5">
          <h2 className="font-semibold mb-1">Total Mensal</h2>
          <p className="text-2xl font-bold">
            {formatCurrency(monthlyTotal)}
            <span className="text-sm font-normal themed-muted"> /mês</span>
          </p>
          <p className="themed-muted text-sm mt-1">
            Soma das despesas recorrentes ativas
          </p>
        </div>

        <div className="themed-card themed-border border rounded-xl p-5">
          <h2 className="font-semibold mb-1">Despesas Ativas</h2>
          <p className="text-2xl font-bold">{activeCount}</p>
          <p className="themed-muted text-sm mt-1">
            {items.length - activeCount} pausada(s)
          </p>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <h2 className="text-xl font-semibold mb-4">
          {editingId ? "Alterar Despesa Recorrente" : "Nova Despesa Recorrente"}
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
              placeholder="Ex.: Condomínio"
              value={form.description}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
            />
          </label>

          <label className="text-sm">
            <span className="block themed-muted mb-1">Valor mensal</span>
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

          <div className="text-sm">
            <label>
              <span className="block themed-muted mb-1">Categoria</span>
              <select
                className="themed-input rounded px-3 py-2 w-full"
                value={form.categoryId}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, categoryId: e.target.value }))
                }
              >
                <option value="">Selecione a categoria</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <Link
              to="/finances/expenses/categories"
              className="inline-block mt-2 text-sm font-medium text-blue-500 hover:text-blue-400 transition"
            >
              + adicionar categoria
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="block themed-muted mb-1">Dia de vencimento</span>
              <input
                type="number"
                min={1}
                max={31}
                className="themed-input rounded px-3 py-2 w-full"
                placeholder="Opcional"
                value={form.dueDay}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, dueDay: e.target.value }))
                }
              />
            </label>

            <label className="text-sm">
              <span className="block themed-muted mb-1">Início</span>
              <input
                type="date"
                className="themed-input rounded px-3 py-2 w-full"
                value={form.startDate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, startDate: e.target.value }))
                }
              />
            </label>
          </div>

          <div className="md:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? "Salvando..." : editingId ? "Atualizar" : "Cadastrar"}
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

      {launchItem ? (
        <div className="themed-card border-2 border-blue-600 rounded-xl p-5 mt-6">
          <h2 className="text-xl font-semibold mb-1">
            Lançar no mês: {launchItem.description}
          </h2>
          <p className="themed-muted text-sm mb-4">
            Cria uma despesa em débito na categoria{" "}
            {launchItem.expense_category_name} e desconta o valor do saldo da
            conta escolhida. O mês lançado deixa de ser projetado no custo de
            vida, para não contar em dobro.
          </p>
          <form
            onSubmit={handleLaunch}
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
          >
            <label className="text-sm">
              <span className="block themed-muted mb-1">Conta a debitar</span>
              <select
                className="themed-input rounded px-3 py-2 w-full"
                value={launchForm.accountId}
                onChange={(e) =>
                  setLaunchForm((prev) => ({
                    ...prev,
                    accountId: e.target.value,
                  }))
                }
              >
                <option value="">Selecione a conta</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({formatCurrency(account.total_value)})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm">
              <span className="block themed-muted mb-1">Data</span>
              <input
                type="date"
                className="themed-input rounded px-3 py-2 w-full"
                value={launchForm.launchDate}
                onChange={(e) =>
                  setLaunchForm((prev) => ({
                    ...prev,
                    launchDate: e.target.value,
                  }))
                }
              />
            </label>

            <label className="text-sm">
              <span className="block themed-muted mb-1">Valor</span>
              <input
                type="text"
                inputMode="decimal"
                className="themed-input rounded px-3 py-2 w-full"
                value={launchForm.value}
                onChange={(e) =>
                  setLaunchForm((prev) => ({
                    ...prev,
                    value: formatCurrencyInput(e.target.value),
                  }))
                }
              />
            </label>

            {accounts.length === 0 ? (
              <p className="md:col-span-3 text-sm text-red-500">
                Nenhuma conta bancária habilitada para pagamentos.
              </p>
            ) : null}

            <div className="md:col-span-3 flex gap-2">
              <button
                type="submit"
                disabled={launching}
                className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
              >
                {launching ? "Lançando..." : "Confirmar débito"}
              </button>
              <button
                type="button"
                onClick={closeLaunch}
                className="themed-card themed-border border px-4 py-2 rounded hover:opacity-90"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="themed-card themed-border border rounded-xl p-5 mt-6">
        <h2 className="text-xl font-semibold mb-4">Cadastradas</h2>
        {items.length === 0 ? (
          <p className="themed-muted">Nenhuma despesa recorrente cadastrada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="themed-muted border-b themed-border">
                  <th className="py-2 pr-4">Descrição</th>
                  <th className="py-2 pr-4">Categoria</th>
                  <th className="py-2 pr-4">Vencimento</th>
                  <th className="py-2 pr-4">Início</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Valor</th>
                  <th className="py-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className={`border-b themed-border last:border-0 ${
                      item.is_active ? "" : "opacity-60"
                    }`}
                  >
                    <td className="py-2 pr-4">{item.description}</td>
                    <td className="py-2 pr-4">{item.expense_category_name}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {item.due_day ? `Dia ${item.due_day}` : "-"}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatDate(item.start_date)}
                    </td>
                    <td className="py-2 pr-4">
                      {item.is_active ? "Ativa" : "Pausada"}
                      {(item.launched_months || []).includes(thisMonth) ? (
                        <span className="block text-xs text-green-600">
                          Lançada este mês
                        </span>
                      ) : item.is_active ? (
                        <span className="block text-xs themed-muted">
                          Pendente este mês
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap">
                      {formatCurrency(item.value)}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <div className="inline-flex gap-3">
                        {item.is_active ? (
                          (item.launched_months || []).includes(thisMonth) ? (
                            <button
                              type="button"
                              disabled
                              title="Esta despesa já foi lançada neste mês"
                              className="themed-muted font-medium opacity-50 cursor-not-allowed"
                            >
                              Lançar no mês
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openLaunch(item)}
                              className="themed-link hover:underline font-medium"
                            >
                              Lançar no mês
                            </button>
                          )
                        ) : null}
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
                          onClick={() => handleToggleActive(item)}
                          className="themed-link hover:underline disabled:opacity-50"
                        >
                          {item.is_active ? "Pausar" : "Reativar"}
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
    </div>
  );
}
