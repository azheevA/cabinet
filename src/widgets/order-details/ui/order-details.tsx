import { ClipboardList } from "lucide-react";
import type { Order, OrderSummary, ProcessingStatus, PaymentStatus } from "@/entities/order";
import { Card } from "@/shared/ui";

export function OrderDetails({ order, summary, processingStatus, paymentStatus }: {
  order: Order;
  summary: OrderSummary;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
}) {
  const processingLabel = processingStatus === "MATCHING"
    ? "Подбор товаров"
    : processingStatus === "RECEIVED"
      ? "Заявка получена"
      : processingStatus === "OFFER_READY"
        ? "Ожидается решение"
        : "Согласовано";

  return (
    <Card className="order-details-card">
      <div className="payer-card__heading">
        <span className="payer-card__icon"><ClipboardList size={18} /></span>
        <div><h3>Детали заявки</h3><span>Справочная информация</span></div>
      </div>
      <div className="detail-list">
        <div><span>Номер заявки</span><strong>№ {order.number}</strong></div>
        <div><span>Количество позиций</span><strong>{order.totalCount}</strong></div>
        <div><span>Подобрано</span><strong>{summary.matchedCount} позиций</strong></div>
        <div><span>Ожидают подбора</span><strong>{summary.pendingCount} позиция</strong></div>
        <div><span>Обработка</span><strong>{processingLabel}</strong></div>
        <div><span>Оплата</span><strong>{paymentStatus === "paid" ? "Оплачено · демо" : "Не оплачено"}</strong></div>
      </div>
    </Card>
  );
}
