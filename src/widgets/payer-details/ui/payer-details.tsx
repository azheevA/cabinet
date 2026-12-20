"use client";

import { AlertCircle, Building2 } from "lucide-react";
import type { OrderPayer } from "@/entities/order";
import { Card } from "@/shared/ui";

export function PayerDetails({ payer }: { payer: OrderPayer }) {
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard access may be unavailable in the current browser context.
    }
  };

  return (
    <Card className="payer-card" id="payer">
      <div className="payer-card__heading">
        <span className="payer-card__icon"><Building2 size={18} /></span>
        <div><h3>Плательщик</h3><span>Реквизиты из заявки</span></div>
      </div>
      <strong className="payer-card__name">{payer.name}</strong>
      <div className="payer-grid">
        <div><span>ИНН</span><button type="button" onClick={() => void copy(payer.inn)} title="Скопировать ИНН">{payer.inn}</button></div>
        <div><span>КПП</span><button type="button" onClick={() => void copy(payer.kpp)} title="Скопировать КПП">{payer.kpp}</button></div>
        <div className="payer-grid__wide"><span>Адрес</span><p>{payer.address}</p></div>
        <div className="payer-grid__wide"><span>Электронная почта</span><a href={`mailto:${payer.email}`}>{payer.email}</a></div>
      </div>
      <div className="payer-card__disclaimer"><AlertCircle size={14} /> {payer.note}</div>
    </Card>
  );
}
