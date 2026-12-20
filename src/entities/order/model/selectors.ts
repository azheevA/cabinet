import { summarizeOrder, type Order, type ProcessingStatus } from "./types";

export { summarizeOrder };

export interface ProcessingPresentation {
  title: string;
  description: string;
  badge: string;
  tone: "blue" | "green" | "amber";
}

export const processingPresentation: Record<ProcessingStatus, ProcessingPresentation> = {
  RECEIVED: {
    title: "Заявка получена",
    description: "Заявка зарегистрирована. Проверяем состав и передаём позиции специалистам по подбору.",
    badge: "Получена",
    tone: "blue"
  },
  MATCHING: {
    title: "Подбираем последнюю позицию",
    description: "9 из 10 товаров уже сопоставлены с предложениями поставщиков. По последней позиции уточняем наличие и условия. Сейчас от вас ничего не требуется.",
    badge: "Подбор товаров",
    tone: "blue"
  },
  OFFER_READY: {
    title: "Предложение по подобранным товарам готово",
    description: "Можно согласовать 9 подобранных позиций на 131 786 ₽ или дождаться предложения по десятой. Это демонстрационный сценарий.",
    badge: "Нужно решение",
    tone: "amber"
  },
  APPROVED: {
    title: "Предложение согласовано",
    description: "В демонстрации подтверждены 9 подобранных позиций. Десятая позиция остаётся вне текущего предложения и будет рассчитана отдельно.",
    badge: "Согласовано",
    tone: "green"
  }
};

export function getOrderProgress(order: Order) {
  return summarizeOrder(order);
}
