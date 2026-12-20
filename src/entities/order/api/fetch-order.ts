import type { Order } from "../model/types";

export async function fetchOrder(number: string): Promise<Order> {
  const response = await fetch(`/api/orders/${number}`, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(response.status === 404 ? "Заявка не найдена" : "Не удалось загрузить данные заявки");
  }

  return response.json() as Promise<Order>;
}
