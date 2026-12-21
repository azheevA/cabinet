import { FileDown, FileText, ShieldCheck, Wallet } from "lucide-react";
import type { OrderInvoice, PaymentStatus } from "@/entities/order";
import { Badge, Card } from "@/shared/ui";

export function PaymentCard({ status, invoice }: { status: PaymentStatus; invoice: OrderInvoice }) {
  const paid = status === "paid";

  return (
    <Card className="payment-card" id="documents">
      <div className="payment-card__top">
        <span className="payment-card__icon"><Wallet size={19} /></span>
        <Badge tone={paid ? "green" : "amber"}>{paid ? "Оплачено · демо" : "Ожидает оплаты"}</Badge>
      </div>
      <h3>{paid ? "Оплата отмечена" : "Счёт доступен"}</h3>
      <p>{paid
        ? "В демонстрации платёж отмечен как полученный. В реальной системе статус пришёл бы из учётной системы или банка."
        : "Это отдельный учебный образец счёта. Спецификация каждого сформированного заказа скачивается в карточке соответствующего черновика."}</p>
      <div className="payment-card__document">
        <span className="payment-card__document-icon"><FileText size={17} /></span>
        <span className="payment-card__document-copy"><small>Номер счёта</small><strong>{invoice.number}</strong></span>
        <span className="payment-card__filetype">PDF · 1 стр.</span>
      </div>
      <a className="button button--secondary payment-card__download" href={invoice.url} download={invoice.filename}>
        <FileDown size={17} /> Скачать учебный счёт PDF
      </a>
      <div className="payment-card__foot"><ShieldCheck size={14} /> {invoice.note}</div>
    </Card>
  );
}
