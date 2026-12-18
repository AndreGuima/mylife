import { Link } from "react-router-dom";

export default function CycleExpensesCard({
  data,
  loading,
  today,
  formatCurrency,
  formatDate,
  onClose,
}) {
  const items = data?.items ?? [];
  // No ciclo atual, lançamentos com data futura (parcelas, recorrentes) já
  // contam no "Gasto no ciclo", mas não na "Situação até hoje".
  const futureItems = today
    ? items.filter((item) => item.launch_date > today)
    : [];
  const futureTotal = futureItems.reduce(
    (acc, item) => acc + Number(item.value || 0),
    0,
  );

  return (
    <div
      id="cycle-expenses-card"
      className="themed-card themed-border border rounded-xl p-5 mb-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-lg font-semibold">Lançamentos do ciclo</h3>
          {data && (
            <p className="themed-muted text-sm">
              Compras no crédito de {formatDate(data.cycle_start)} a{" "}
              {formatDate(data.cycle_end)} · {items.length} lançamento(s)
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="themed-card themed-border border px-3 py-1 rounded hover:opacity-90 text-sm"
        >
          Fechar
        </button>
      </div>

      {loading && !data ? (
        <p className="themed-muted">Carregando lançamentos...</p>
      ) : !data ? (
        <p className="themed-muted">
          Não foi possível carregar os lançamentos.
        </p>
      ) : items.length === 0 ? (
        <p className="themed-muted">Nenhum gasto no crédito neste ciclo.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="themed-border border-b themed-muted">
                  <th className="py-2 pr-4 font-medium">Data</th>
                  <th className="py-2 pr-4 font-medium">Descrição</th>
                  <th className="py-2 pr-4 font-medium">Categoria</th>
                  <th className="py-2 font-medium text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isFuture = Boolean(today && item.launch_date > today);
                  return (
                    <tr
                      key={item.id}
                      className={`themed-border border-b last:border-b-0 ${
                        isFuture ? "opacity-70" : ""
                      }`}
                    >
                      <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                        {formatDate(item.launch_date)}
                      </td>
                      <td className="py-2 pr-4">
                        <span>{item.description}</span>
                        <span className="inline-flex flex-wrap gap-1 ml-2 align-middle">
                          {isFuture && (
                            <span className="text-xs rounded-full px-2 py-0.5 bg-amber-500/15 text-amber-600">
                              Futuro
                            </span>
                          )}
                          {item.recurring_expense_id != null && (
                            <span className="text-xs rounded-full px-2 py-0.5 bg-blue-500/15 text-blue-500">
                              Recorrente
                            </span>
                          )}
                          {item.invoice_paid_at && (
                            <span className="text-xs rounded-full px-2 py-0.5 bg-emerald-500/15 text-emerald-600">
                              Pago
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-2 pr-4 themed-muted">
                        {item.expense_category_name || "-"}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap tabular-nums">
                        {formatCurrency(item.value)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="themed-border border-t font-semibold">
                  <td className="pt-3" colSpan={3}>
                    Total
                  </td>
                  <td className="pt-3 text-right tabular-nums">
                    {formatCurrency(data.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {futureItems.length > 0 && (
            <p className="themed-muted text-sm mt-3">
              {futureItems.length} lançamento(s) com data futura somam{" "}
              {formatCurrency(futureTotal)}: entram no gasto do ciclo, mas não
              na situação até hoje.
            </p>
          )}

          <div className="mt-3 text-sm">
            <Link
              to="/finances/expenses"
              className="themed-link hover:underline"
            >
              Gerenciar lançamentos
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
