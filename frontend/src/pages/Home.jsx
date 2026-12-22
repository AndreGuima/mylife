import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import quotesService from "../services/quotesService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import { useAuth } from "../contexts/useAuth";

function formatQuoteCreatedAt(value) {
  if (!value) return "Data não informada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data não informada";
  return date.toLocaleDateString("pt-BR");
}

export default function Home() {
  const [quote, setQuote] = useState(null);
  const [loadingQuote, setLoadingQuote] = useState(true);

  const { user } = useAuth();

  // ============================
  // ✨ Quote do Dia
  // ============================
  useEffect(() => {
    if (!user) {
      return;
    }

    async function loadQuote() {
      try {
        const q = await quotesService.getQuoteOfTheDay();
        setQuote(q);
      } catch (err) {
        notify.error(getApiErrorMessage(err, "Erro ao carregar quote do dia"));
      } finally {
        setLoadingQuote(false);
      }
    }

    loadQuote();
  }, [user]);

  const homeModuleCardClass =
    "mb-6 flex flex-col gap-3 rounded-xl border themed-border themed-card p-4 sm:mb-8 sm:flex-row sm:items-center sm:justify-between sm:gap-4";
  const homeModuleButtonClass =
    "inline-flex w-full items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 sm:w-auto sm:px-4 whitespace-nowrap";

  // ============================
  // ⏳ Loading inicial
  // ============================
  if (user && loadingQuote) {
    return (
      <div className="animate-pulse p-6 max-w-5xl mx-auto">
        <div className="h-6 bg-[var(--line-color)] rounded w-48 mb-6"></div>
        <div className="h-24 bg-[var(--line-color)] rounded"></div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-3xl font-bold mb-6">Home</h1>

      {/* ============================
          ✨ Quote do Dia
      ============================ */}
      {quote ? (
        <div className="p-6 bg-gradient-to-r from-blue-500 to-blue-700 text-white shadow-xl rounded-xl mb-10">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold mb-3">✨ Quote do Dia</h2>
              <p className="text-2xl italic mb-3">"{quote.text}"</p>
              <div className="font-light">— {quote.author}</div>
              <p className="text-sm text-blue-100 mt-2">
                Cadastrada em: {formatQuoteCreatedAt(quote.created_at)}
              </p>
            </div>

            <Link
              to="/quotes"
              className="inline-flex items-center justify-center bg-white text-blue-700 px-4 py-2 rounded hover:bg-blue-50 font-medium whitespace-nowrap h-fit"
            >
              Ir para Frases
            </Link>
          </div>
        </div>
      ) : (
        <p className="themed-muted mb-10">
          Você ainda não possui quotes cadastradas.
          <Link to="/quotes/new" className="themed-link underline ml-1">
            Criar agora →
          </Link>
        </p>
      )}

      <div className={homeModuleCardClass}>
        <div>
          <h2 className="text-xl font-semibold">
            Módulo de Metas e Conquistas
          </h2>
          <p className="themed-muted text-sm mt-1">
            Planeje metas com método SMART, marcos em timeline e vínculo com
            hábitos para acompanhar suas conquistas.
          </p>
        </div>
        <Link to="/dreams" className={homeModuleButtonClass}>
          Abrir Metas e Conquistas
        </Link>
      </div>

      <div className={homeModuleCardClass}>
        <div>
          <h2 className="text-xl font-semibold">Módulo de Finanças</h2>
          <p className="themed-muted text-sm mt-1">
            Gerencie patrimônio, despesas e investimentos em um só lugar.
          </p>
        </div>
        <Link to="/finances" className={homeModuleButtonClass}>
          Abrir Finanças
        </Link>
      </div>

      <div className={homeModuleCardClass}>
        <div>
          <h2 className="text-xl font-semibold">Gerenciamento do Dia</h2>
          <p className="themed-muted text-sm mt-1">
            Organize sua rotina diária e acompanhe atividades do dia em um só
            lugar.
          </p>
        </div>
        <Link to="/day-management" className={homeModuleButtonClass}>
          Abrir Gerenciamento do Dia
        </Link>
      </div>
    </div>
  );
}
