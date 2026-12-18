// Converte a carteira de investimentos em "contas dinâmicas" de patrimônio,
// uma por tipo de investimento cadastrado (Ação, FII, ETF...).

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundCents(value) {
  return Math.round(value * 100) / 100;
}

// Valor de mercado do ativo. Sem cotação sincronizada (BRAPI indisponível ou
// ativo recém-cadastrado), usa o valor investido para não zerar o patrimônio.
export function getInvestmentMarketValue(item) {
  const quantity = toNumber(item?.quantity);
  const hasPrice = item?.current_price != null && item?.current_price !== "";
  const price = hasPrice
    ? toNumber(item.current_price)
    : toNumber(item?.average_price);
  return quantity * price;
}

export function buildInvestmentTypeAccounts(investments = [], types = []) {
  const accounts = new Map();

  (types || []).forEach((type) => {
    accounts.set(String(type.id), {
      id: `investment-type-${type.id}`,
      investment_type_id: type.id,
      code: type.code || "",
      name: type.name,
      total_value: 0,
      invested_value: 0,
      assets_count: 0,
      unpriced_count: 0,
      last_price_update: null,
    });
  });

  (investments || []).forEach((item) => {
    const key = String(item?.investment_type_id ?? "");
    if (!key) return;

    if (!accounts.has(key)) {
      accounts.set(key, {
        id: `investment-type-${key}`,
        investment_type_id: item.investment_type_id,
        code: item.asset_type || "",
        name: item.investment_type_name || "Sem tipo",
        total_value: 0,
        invested_value: 0,
        assets_count: 0,
        unpriced_count: 0,
        last_price_update: null,
      });
    }

    const account = accounts.get(key);
    account.total_value += getInvestmentMarketValue(item);
    account.invested_value +=
      toNumber(item.quantity) * toNumber(item.average_price);
    account.assets_count += 1;
    if (item.current_price == null || item.current_price === "") {
      account.unpriced_count += 1;
    }
    if (
      item.price_updated_at &&
      (!account.last_price_update ||
        item.price_updated_at > account.last_price_update)
    ) {
      account.last_price_update = item.price_updated_at;
    }
  });

  return [...accounts.values()]
    .filter((account) => account.assets_count > 0)
    .map((account) => {
      const totalValue = roundCents(account.total_value);
      const investedValue = roundCents(account.invested_value);
      const result = roundCents(totalValue - investedValue);
      return {
        ...account,
        total_value: totalValue,
        invested_value: investedValue,
        result,
        result_percentage:
          investedValue > 0 ? (result / investedValue) * 100 : null,
      };
    })
    .sort(
      (a, b) =>
        b.total_value - a.total_value || a.name.localeCompare(b.name, "pt-BR"),
    );
}
