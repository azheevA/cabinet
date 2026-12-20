import { RefreshCw } from "lucide-react";
import type { Order, OrderSummary, ProcessingStatus } from "@/entities/order";
import { processingPresentation } from "@/entities/order";
import { Badge } from "@/shared/ui";

export function OrderHero({ order, summary, status }: {
  order: Order;
  summary: OrderSummary;
  status: ProcessingStatus;
}) {
  const presentation = processingPresentation[status];

  return (
    <section className="order-hero" aria-labelledby="order-title">
      <div className="order-hero__main">
        <div className="order-hero__meta"><span>ЗАЯВКА</span><span className="order-hero__dot" /> <span>ВХОДЯЩИЙ ЗАКАЗ</span></div>
        <div className="order-hero__title-row">
          <h2 id="order-title">№ {order.number}</h2>
          <Badge tone={presentation.tone}>{presentation.badge}</Badge>
        </div>
        <p className="order-hero__subtitle">Покупатель: {order.payer.name}</p>
        <div className="order-hero__facts">
          <div><span>Позиций в заявке</span><strong>{order.totalCount}</strong></div>
          <div><span>Подобрано</span><strong>{summary.matchedCount} <small>из {order.totalCount}</small></strong></div>
          <div><span>Счёт</span><strong>{order.invoice.number}</strong></div>
        </div>
      </div>
      <div className="order-hero__status">
        <div className="order-hero__status-top"><span className="status-orb"><RefreshCw size={17} /></span><span>ТЕКУЩИЙ ЭТАП</span></div>
        <h3>{presentation.title}</h3>
        <p>{presentation.description}</p>
      </div>
    </section>
  );
}
