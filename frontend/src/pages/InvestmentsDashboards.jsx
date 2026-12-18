import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import investmentsService from "../services/investmentsService";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import PieDonutChart from "../components/charts/PieDonutChart";
import { describeArc } from "../utils/charts/pieMath";

const PIE_COLORS = [
  "#0ea5e9",
  "#22c55e",
  "#f59e0b",
  "#ef4444",
  "#14b8a6",
  "#3b82f6",
  "#f97316",
  "#84cc16",
];

const UNTYPED_KEY = "__untyped__";

function getTypeKey(item) {
  return item.investment_type_id != null
    ? String(item.investment_type_id)
    : UNTYPED_KEY;
}

function getTypeLabel(item) {
  return String(item.investment_type_name || "").trim() || "Sem tipo";
}

function getCurrentValue(item) {
  return Number(item.quantity || 0) * Number(item.current_price || 0);
}

function getInvestedValue(item) {
  return Number(item.quantity || 0) * Number(item.average_price || 0);
}

function getQuantitySuffix(code) {
  if (code === "fii") return "cotas";
  if (code === "stock") return "ações";
  return "unidades";
}

// Agrupa a carteira pelos tipos cadastrados pelo usuário, do maior para o
// menor valor atual (empate: maior valor investido).
function groupInvestmentsByType(investments) {
  const grouped = new Map();

  (investments || []).forEach((item) => {
    const key = getTypeKey(item);
    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        label: getTypeLabel(item),
        code: item.asset_type || "",
        items: [],
        currentTotal: 0,
        investedTotal: 0,
      });
    }
    const group = grouped.get(key);
    group.items.push(item);
    group.currentTotal += getCurrentValue(item);
    group.investedTotal += getInvestedValue(item);
  });

  return [...grouped.values()].sort(
    (a, b) =>
      b.currentTotal - a.currentTotal ||
      b.investedTotal - a.investedTotal ||
      a.label.localeCompare(b.label, "pt-BR"),
  );
}

function buildTypeSummary(typeGroups) {
  return typeGroups
    .map((group) => ({
      sector: group.label,
      total: group.currentTotal,
      count: group.items.length,
    }))
    .filter((item) => item.total > 0);
}

function buildSectorSummary(items) {
  const grouped = items.reduce((acc, item) => {
    const sectorName = String(item.sector || "").trim() || "Sem setor";

    if (!acc[sectorName]) {
      acc[sectorName] = {
        sector: sectorName,
        total: 0,
        count: 0,
      };
    }

    acc[sectorName].total += getCurrentValue(item);
    acc[sectorName].count += 1;
    return acc;
  }, {});

  return Object.values(grouped).sort((a, b) => b.total - a.total);
}

function buildInvestedSummary(items) {
  const grouped = items.reduce((acc, item) => {
    const ticker = String(item.ticker || "")
      .trim()
      .toUpperCase();
    const assetName = ticker || String(item.name || "").trim() || "Sem ticker";

    if (!acc[assetName]) {
      acc[assetName] = {
        asset: assetName,
        total: 0,
        count: 0,
      };
    }

    acc[assetName].total += getInvestedValue(item);
    acc[assetName].count += Number(item.quantity || 0);
    return acc;
  }, {});

  return Object.values(grouped).sort((a, b) => b.total - a.total);
}

function buildPieSlices(summary) {
  const total = summary.reduce((acc, item) => acc + Number(item.total || 0), 0);
  if (total <= 0 || summary.length === 0) return { total, slices: [] };

  let startAngle = 0;
  const slices = summary.map((item, index) => {
    const percentage = (item.total / total) * 100;
    const angle = (item.total / total) * 360;
    const endAngle = startAngle + angle;
    const label = item.sector || item.asset;
    const slice = {
      id: label,
      label,
      ...item,
      percentage,
      color: PIE_COLORS[index % PIE_COLORS.length],
      path: describeArc(110, 110, 95, startAngle, endAngle),
    };
    startAngle = endAngle;
    return slice;
  });

  return { total, slices };
}

function PieCard({ title, summary, ariaLabel, countSuffix }) {
  const { total, slices } = useMemo(() => buildPieSlices(summary), [summary]);
  const [hoveredSlice, setHoveredSlice] = useState(null);

  return (
    <div className="themed-card themed-border border rounded-xl p-5">
      <h2 className="font-semibold mb-3">{title}</h2>
      <PieDonutChart
        slices={slices}
        total={total}
        hoveredId={hoveredSlice}
        setHoveredId={setHoveredSlice}
        ariaLabel={ariaLabel}
        countSuffix={countSuffix}
      />
    </div>
  );
}

export default function InvestmentsDashboards() {
  const [investments, setInvestments] = useState([]);

  useEffect(() => {
    async function loadData() {
      try {
        const data = await investmentsService.list();
        setInvestments(Array.isArray(data) ? data : []);
      } catch (err) {
        notify.error(getApiErrorMessage(err, "Erro ao carregar dashboards"));
      }
    }

    loadData();
  }, []);

  const typeGroups = useMemo(
    () =>
      groupInvestmentsByType(investments).map((group) => ({
        ...group,
        sectorSummary: buildSectorSummary(group.items),
        investedSummary: buildInvestedSummary(group.items),
      })),
    [investments],
  );
  const typeSummary = useMemo(() => buildTypeSummary(typeGroups), [typeGroups]);

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6 gap-3">
        <h1 className="text-3xl font-bold">Dashboard de Investimentos</h1>
        <Link
          to="/finances/investments"
          className="themed-card themed-border border px-3 py-2 rounded hover:opacity-90 transition"
        >
          Voltar para Investimentos
        </Link>
      </div>

      <p className="themed-muted mb-6">
        Distribuição da carteira por tipo e setor com base no valor atual e por
        ativo com base no valor investido.
      </p>

      {typeGroups.length === 0 ? (
        <div className="themed-card themed-border border rounded-xl p-5">
          <p className="themed-muted">
            Nenhum investimento cadastrado para montar os gráficos.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="xl:col-span-2">
            <PieCard
              title="Carteira por Tipo"
              summary={typeSummary}
              ariaLabel="Gráfico de pizza da carteira por tipo de investimento"
              countSuffix="ativos"
            />
          </div>

          {typeGroups.map((group) => (
            <Fragment key={group.key}>
              <PieCard
                title={`${group.label} por Setor`}
                summary={group.sectorSummary}
                ariaLabel={`Gráfico de pizza de ${group.label} por setor`}
                countSuffix="ativos"
              />
              <PieCard
                title={`${group.label} por Ativo (valor investido)`}
                summary={group.investedSummary}
                ariaLabel={`Gráfico de pizza de ${group.label} por ativo pelo valor investido`}
                countSuffix={getQuantitySuffix(group.code)}
              />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
