const KOPECKS_PER_RUBLE = BigInt(100);
const MAX_INT32_KOPECKS = BigInt("2147483647");

export interface ApiErrorBody {
  message?: string;
  code?: string;
}

export async function procurementApi<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: Record<string, unknown> } = {},
): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = await response.json().catch(() => ({})) as ApiErrorBody & T;
  if (!response.ok) {
    const message = response.status === 401
      ? "Сессия завершена. Войдите в систему повторно."
      : payload.message ?? "Не удалось выполнить запрос к закупочному API.";
    throw new Error(message);
  }
  return payload;
}

export function parseRublesToKopecks(value: string): number | null {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  const total = whole * KOPECKS_PER_RUBLE + fraction;
  if (total > MAX_INT32_KOPECKS) return null;
  return Number(total);
}

export function parseOptionalInteger(value: FormDataEntryValue | null): number | null | undefined {
  if (value === null) return undefined;
  const text = String(value).trim();
  if (text === "") return null;
  if (!/^\d{1,10}$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : undefined;
}

export function formatKopecks(value: number | string | bigint): string {
  const amount = typeof value === "bigint" ? value : BigInt(value);
  const rubles = amount / KOPECKS_PER_RUBLE;
  const kopecks = (amount % KOPECKS_PER_RUBLE).toString().padStart(2, "0");
  return `${rubles.toLocaleString("ru-RU")},${kopecks} ₽`;
}
