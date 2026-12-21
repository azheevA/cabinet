import { RefreshCw } from "lucide-react";
import type { Order, OrderSummary, ProcessingStatus } from "@/entities/order";
import { processingPresentation } from "@/entities/order";
import { Badge } from "@/shared/ui";
import { formatMoney } from "@/shared/lib/format";

export function OrderHero({ order, summary, status }: {
  order: Order;
  summary: OrderSummary;
  status: ProcessingStatus;
}) {
  const presentation = processingPresentation[status];
  const completion = order.totalCount > 0
    ? Math.round((summary.matchedCount / order.totalCount) * 100)
    : 0;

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
        <div className="order-hero__estimate">
          <div>
            <span>Оценено по подобранным позициям</span>
            <strong>{formatMoney(summary.totalKopecks)}</strong>
          </div>
          <small>{summary.matchedCount} из {order.totalCount} позиций · необработанные строки не включены</small>
        </div>
        <div className="order-hero__completion">
          <div className="order-hero__completion-copy"><span>Подбор позиций</span><strong>{completion}%</strong></div>
          <div
            className="order-hero__progress"
            role="progressbar"
            aria-label="Подобрано товарных позиций"
            aria-valuemin={0}
            aria-valuemax={order.totalCount}
            aria-valuenow={summary.matchedCount}
          >
            <span style={{ width: `${completion}%` }} />
          </div>
        </div>
      </div>
      <div className="order-hero__status" aria-live="polite" aria-atomic="true">
        <div className="order-hero__status-top"><span className="status-orb"><RefreshCw size={17} /></span><span>ТЕКУЩИЙ ЭТАП</span></div>
        <h3>{presentation.title}</h3>
        <p>{presentation.description}</p>
      </div>
    </section>
  );
}
