function escapeCsvCell(value) {
  const text = String(value ?? "");
  if (/[;"\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

// Número com vírgula decimal e sem separador de milhar, para que planilhas
// em pt-BR reconheçam o valor como número (e não como texto "R$ ...").
function formatCsvNumber(value) {
  if (value == null || !Number.isFinite(Number(value))) return "";
  return Number(value).toFixed(2).replace(".", ",");
}

function formatCsvDate(dateKey) {
  const [year, month, day] = String(dateKey).split("-");
  return `${day}/${month}/${year}`;
}

/**
 * Monta o CSV da evolução do patrimônio: uma linha por data, com o total e o
 * saldo de cada conta. Contas sem valor naquela data ficam em branco.
 */
export function buildPatrimonyCsv(points, totalSeries, accountSeries) {
  const headers = [
    "Data",
    "Total",
    ...accountSeries.map((series) => series.label),
  ];
  const rows = points.map((point, index) => [
    formatCsvDate(point.dateKey),
    formatCsvNumber(totalSeries.values[index]),
    ...accountSeries.map((series) => formatCsvNumber(series.values[index])),
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(";"))
    .join("\r\n");
}

export function downloadCsv(csv, filename) {
  const blob = new Blob([`\uFEFF${csv}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
