const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0
});

const integer = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

export function formatMoney(kopecks: number): string {
  return rubles.format(kopecks / 100);
}

export function formatUnitPrice(kopecks: number): string {
  return `${integer.format(kopecks / 100)} ₽`;
}

export function formatQuantity(value: number, unit: string): string {
  return `${integer.format(value)} ${unit}`;
}
