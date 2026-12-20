"use client";

import { useState } from "react";
import { AlertCircle, Building2, Check, Copy } from "lucide-react";
import type { OrderPayer } from "@/entities/order";
import { Card } from "@/shared/ui";

type CopyState = "idle" | "copied" | "failed";

function CopyValue({ label, value }: { label: string; value: string }) {
  const [copyState, setCopyState] = useState<CopyState>("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div className="payer-grid__copy-row">
      <span>{label}</span>
      <button
        className="copy-value"
        type="button"
        onClick={() => void copy()}
        aria-label={`Скопировать ${label.toLowerCase()}: ${value}`}
        title={`Скопировать ${label.toLowerCase()}`}
      >
        <span>{value}</span>
        {copyState === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copyState === "copied" ? `${label} скопирован` : copyState === "failed" ? "Не удалось скопировать значение" : ""}
      </span>
    </div>
  );
}

export function PayerDetails({ payer }: { payer: OrderPayer }) {
  return (
    <Card className="payer-card" id="payer">
      <div className="payer-card__heading">
        <span className="payer-card__icon"><Building2 size={18} /></span>
        <div><h3>Плательщик</h3><span>Реквизиты из заявки</span></div>
      </div>
      <strong className="payer-card__name">{payer.name}</strong>
      <div className="payer-grid">
        <CopyValue label="ИНН" value={payer.inn} />
        <CopyValue label="КПП" value={payer.kpp} />
        <div className="payer-grid__wide"><span>Адрес</span><p>{payer.address}</p></div>
        <div className="payer-grid__wide"><span>Электронная почта</span><a href={`mailto:${payer.email}`}>{payer.email}</a></div>
      </div>
      <div className="payer-card__disclaimer"><AlertCircle size={14} /> {payer.note}</div>
    </Card>
  );
}
