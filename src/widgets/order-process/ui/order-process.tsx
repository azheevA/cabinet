import { Truck } from "lucide-react";
import type { ProcessingStatus } from "@/entities/order";
import { OrderTimeline } from "@/entities/order";
import { ApproveOfferButton } from "@/features/approve-offer";
import { Badge, Card } from "@/shared/ui";

export function OrderProcess({ status, onApprove }: { status: ProcessingStatus; onApprove: () => void }) {
  const nextStep = status === "RECEIVED"
    ? "Проверим состав заявки и передадим товары специалистам по подбору."
    : status === "MATCHING"
      ? "Завершим подбор последней позиции и обновим предложение."
      : status === "OFFER_READY"
        ? "Подтвердите 9 доступных позиций или дождитесь подбора оставшегося товара."
        : "После согласования можно перейти к оплате. Отгрузка начнётся после её подтверждения.";

  const stageLabel = status === "APPROVED" ? "Согласовано" : status === "OFFER_READY" ? "Нужно решение" : status === "RECEIVED" ? "Получена" : "В работе";
  const stageTone = status === "APPROVED" ? "green" : status === "OFFER_READY" ? "amber" : "blue";

  return (
    <Card className="workflow-card">
      <div className="card-heading-row">
        <div><p className="eyebrow">ПРОЦЕСС ОБРАБОТКИ</p><h2>Как продвигается заявка</h2></div>
        <Badge tone={stageTone}>{stageLabel}</Badge>
      </div>
      <OrderTimeline status={status} />
      <div className="workflow-card__next">
        <span className="workflow-card__next-icon"><Truck size={17} /></span>
        <div><strong>Что дальше</strong><p>{nextStep}</p></div>
      </div>
      {status === "OFFER_READY" ? <ApproveOfferButton onApprove={onApprove} /> : null}
      {status === "APPROVED" ? (
        <p className="workflow-card__approved-note">Согласовано 9 позиций. Подбор десятой позиции продолжается отдельно.</p>
      ) : null}
    </Card>
  );
}
