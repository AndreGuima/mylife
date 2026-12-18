import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import investmentTypesService from "../services/investmentTypesService";
import { confirm, notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";

export default function InvestmentTypes() {
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const nameInputRef = useRef(null);

  const filteredTypes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const sorted = [...types].sort((a, b) =>
      String(a.name).localeCompare(String(b.name), "pt-BR", {
        sensitivity: "base",
      }),
    );
    if (!query) return sorted;
    return sorted.filter((item) =>
      String(item.name || "")
        .toLowerCase()
        .includes(query),
    );
  }, [types, searchQuery]);

  const totalInvestments = useMemo(
    () =>
      types.reduce((acc, item) => acc + Number(item.investments_count || 0), 0),
    [types],
  );

  useEffect(() => {
    async function loadTypes() {
      try {
        const data = await investmentTypesService.list();
        setTypes(Array.isArray(data) ? data : []);
      } catch (err) {
        notify.error(
          getApiErrorMessage(err, "Erro ao carregar tipos de investimento"),
        );
      } finally {
        setLoading(false);
      }
    }

    loadTypes();
  }, []);

  function resetForm() {
    setName("");
    setEditingId(null);
  }

  function startEdit(item) {
    setEditingId(item.id);
    setName(item.name || "");
    nameInputRef.current?.focus();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmedName = name.trim();

    if (!trimmedName) {
      notify.error("Informe o nome do tipo");
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const updated = await investmentTypesService.update(editingId, {
          name: trimmedName,
        });
        setTypes((prev) =>
          prev.map((item) => (item.id === editingId ? updated : item)),
        );
        notify.success("Tipo atualizado");
      } else {
        const created = await investmentTypesService.create({
          name: trimmedName,
        });
        setTypes((prev) => [...prev, created]);
        notify.success("Tipo criado");
      }
      resetForm();
    } catch (err) {
      notify.error(getApiErrorMessage(err, "Erro ao salvar tipo"));
    } finally {
      setSaving(false);
    }
  }

  function handleRemove(item) {
    confirm({
      message: `Deseja remover o tipo "${item.name}"?`,
      confirmText: "Remover",
      cancelText: "Cancelar",
      variant: "danger",
      onConfirm: async () => {
        setRemovingId(item.id);
        try {
          await investmentTypesService.remove(item.id);
          setTypes((prev) => prev.filter((type) => type.id !== item.id));
          if (editingId === item.id) resetForm();
          notify.success("Tipo removido");
        } catch (err) {
          notify.error(getApiErrorMessage(err, "Erro ao remover tipo"));
        } finally {
          setRemovingId(null);
        }
      },
    });
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-2 gap-3">
        <h1 className="text-3xl font-bold">Tipos de Investimento</h1>
        <Link
          to="/finances/investments"
          className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
        >
          Voltar para Investimentos
        </Link>
      </div>
      <p className="themed-muted mb-6">
        Organize sua carteira por classe de ativo (Ações, FIIs, ETFs, Renda
        Fixa, Cripto...). Tipos em uso não podem ser removidos.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <div className="themed-card themed-border border rounded-xl p-4">
          <p className="themed-muted text-sm">Tipos cadastrados</p>
          <p className="text-2xl font-semibold">{types.length}</p>
        </div>
        <div className="themed-card themed-border border rounded-xl p-4">
          <p className="themed-muted text-sm">Investimentos vinculados</p>
          <p className="text-2xl font-semibold">{totalInvestments}</p>
        </div>
      </div>

      <div className="themed-card themed-border border rounded-xl p-5 mb-6">
        <h2 className="text-xl font-semibold mb-4">
          {editingId ? "Editar tipo" : "Novo tipo"}
        </h2>
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3"
        >
          <input
            ref={nameInputRef}
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do tipo (ex: ETF, Renda Fixa)"
            aria-label="Nome do tipo"
            className="themed-input rounded px-3 py-2"
          />

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
            >
              {saving
                ? "Salvando..."
                : editingId
                  ? "Salvar alterações"
                  : "Criar"}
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

      <div className="themed-card themed-border border rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="text-xl font-semibold">Tipos cadastrados</h2>
          {types.length > 0 && (
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar tipo..."
              aria-label="Buscar tipo"
              className="themed-input rounded px-3 py-2 sm:w-64"
            />
          )}
        </div>

        {loading ? (
          <p className="themed-muted">Carregando...</p>
        ) : types.length === 0 ? (
          <p className="themed-muted">Nenhum tipo cadastrado.</p>
        ) : filteredTypes.length === 0 ? (
          <p className="themed-muted">
            Nenhum tipo encontrado para a pesquisa.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="themed-border border-b themed-muted text-sm">
                  <th className="py-2 px-4 font-medium">Nome</th>
                  <th className="py-2 px-4 font-medium text-right">
                    Investimentos
                  </th>
                  <th className="py-2 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredTypes.map((item) => {
                  const inUse = Number(item.investments_count || 0) > 0;
                  return (
                    <tr
                      key={item.id}
                      className={`themed-border border-b last:border-b-0 ${
                        editingId === item.id ? "bg-blue-500/10" : ""
                      }`}
                    >
                      <td className="py-3 px-4 font-medium">{item.name}</td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {item.investments_count || 0}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex justify-end gap-3 text-sm">
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="themed-link hover:underline"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={removingId === item.id || inUse}
                            title={
                              inUse
                                ? "Tipo em uso por investimentos"
                                : "Remover tipo"
                            }
                            onClick={() => handleRemove(item)}
                            className="text-red-600 hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                          >
                            Remover
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
