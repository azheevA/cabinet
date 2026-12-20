import { Check, Circle, LoaderCircle } from "lucide-react";
import type { ProcessingStatus } from "../model/types";

const stages = [
  { id: "received", label: "Заявка получена", hint: "Передали в работу" },
  { id: "matching", label: "Подбор товаров", hint: "Сверяем позиции и наличие" },
  { id: "offer", label: "Предложение и согласование", hint: "Проверяем состав и стоимость" }
] as const;

const progressByStatus: Record<ProcessingStatus, number> = {
  RECEIVED: 0,
  MATCHING: 1,
  OFFER_READY: 2,
  APPROVED: 3
};

export function OrderTimeline({ status }: { status: ProcessingStatus }) {
  const progress = progressByStatus[status];

  return (
    <ol className="timeline" aria-label="Этапы обработки заявки">
      {stages.map((stage, index) => {
        const complete = index < progress;
        const active = index === progress && progress < stages.length;
        const current = active || (status === "APPROVED" && index === stages.length - 1);

        return (
          <li className={`timeline__step ${complete ? "is-complete" : ""} ${active ? "is-active" : ""}`} key={stage.id}>
            <span className="timeline__marker" aria-hidden="true">
              {complete ? <Check size={15} strokeWidth={2.6} /> : active ? <LoaderCircle size={15} /> : <Circle size={11} />}
            </span>
            <span className="timeline__copy" aria-current={current ? "step" : undefined}>
              <span className="timeline__label">{stage.label}</span>
              <span className="timeline__hint">{stage.hint}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
