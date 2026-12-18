export const INVESTMENT_SECTORS_BY_ASSET_TYPE = Object.freeze({
  stock: Object.freeze([
    "Financeiro",
    "Utilidade Pública",
    "Materiais Básicos",
    "Petróleo/Gás",
  ]),
  fii: Object.freeze(["Papel", "Logistico", "Lajes", "Shopping"]),
});

export function getInvestmentSectorOptions(assetType) {
  return INVESTMENT_SECTORS_BY_ASSET_TYPE[assetType] || [];
}

// Tipos com setores predefinidos (Ação, FII) só aceitam opções da lista;
// tipos personalizados aceitam setor livre.
export function normalizeInvestmentSector(assetType, sector) {
  const options = getInvestmentSectorOptions(assetType);
  const normalized = String(sector || "").trim();
  if (options.length === 0) return normalized.slice(0, 120);
  return options.includes(normalized) ? normalized : "";
}
