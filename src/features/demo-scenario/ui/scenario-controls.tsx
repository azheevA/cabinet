import { FlaskConical, Info } from "lucide-react";
import type { PaymentStatus, ProcessingStatus } from "@/entities/order";

const scenarios: { value: ProcessingStatus; title: string }[] = [
  { value: "RECEIVED", title: "Заявка получена" },
  { value: "MATCHING", title: "Подбор · 9 из 10" },
  { value: "OFFER_READY", title: "Предложение готово" },
  { value: "APPROVED", title: "Предложение согласовано" }
];

export function ScenarioControls({
  processingStatus,
  paymentStatus,
  onProcessingChange,
  onPaymentChange
}: {
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  onProcessingChange: (value: ProcessingStatus) => void;
  onPaymentChange: (value: PaymentStatus) => void;
}) {
  return (
    <section className="scenario-panel" aria-labelledby="scenario-title">
      <div className="scenario-panel__heading">
        <span className="scenario-panel__icon"><FlaskConical size={17} /></span>
        <div>
          <h2 id="scenario-title">Проверка состояний</h2>
          <p>Переключатель для демонстрации интерфейса</p>
        </div>
      </div>
      <div className="scenario-panel__controls">
        <label className="field-label" htmlFor="processing-scenario">Обработка заявки</label>
        <select
          id="processing-scenario"
          className="scenario-select"
          value={processingStatus}
          onChange={(event) => onProcessingChange(event.target.value as ProcessingStatus)}
        >
          {scenarios.map((scenario) => <option key={scenario.value} value={scenario.value}>{scenario.title}</option>)}
        </select>
        <label className="field-label" htmlFor="payment-scenario">Статус оплаты</label>
        <select
          id="payment-scenario"
          className="scenario-select"
          value={paymentStatus}
          onChange={(event) => onPaymentChange(event.target.value as PaymentStatus)}
        >
          <option value="unpaid">Не оплачено</option>
          <option value="paid">Оплачено · демо</option>
        </select>
      </div>
      <p className="scenario-panel__note"><Info size={14} /> Это локальная симуляция: переключение не изменяет заказ в учётной системе и не отправляет данные.</p>
    </section>
  );
}
