"use client";

import { useRef, useState } from "react";
import { procurementApi } from "../api/client";
import { readOrderImportFile } from "../lib/order-import-file";

type ImportIssue = { row: number; field: string; message: string };
type ImportDecision = {
  externalOrderId: string;
  orderNumber: string;
  itemCount: number;
  totalKopecks: number;
  status: "NEW" | "ALREADY_IMPORTED" | "CONFLICT";
  message: string;
};
type PreviewResponse = {
  preview: {
    sourceRowCount: number;
    orders: ImportDecision[];
    issues: ImportIssue[];
    newOrderCount: number;
    duplicateOrderCount: number;
    conflictCount: number;
    canImport: boolean;
  };
};
type ImportResponse = {
  message: string;
  createdOrders: number;
  createdItems: number;
  skippedDuplicates: number;
};

const statusLabels: Record<ImportDecision["status"], string> = {
  NEW: "Новый заказ",
  ALREADY_IMPORTED: "Уже импортирован",
  CONFLICT: "Конфликт",
};

export function OrderImportPanel({ onImported }: { onImported: () => Promise<void> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<unknown[][] | null>(null);
  const [preview, setPreview] = useState<PreviewResponse["preview"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function reset() {
    setRows(null);
    setPreview(null);
    setError("");
    setNotice("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function inspectFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    setPreview(null);
    setRows(null);
    try {
      const parsedRows = await readOrderImportFile(file);
      setRows(parsedRows);
      const result = await procurementApi<PreviewResponse>("/api/procurement/orders/import/preview", {
        method: "POST",
        body: { rows: parsedRows },
      });
      setPreview(result.preview);
    } catch (caught) {
      setRows(null);
      setError(caught instanceof Error ? caught.message : "Не удалось прочитать файл импорта");
    } finally {
      setBusy(false);
    }
  }

  async function commitImport() {
    if (!rows || !preview?.canImport) return;
    const confirmed = window.confirm(
      `Импортировать ${preview.newOrderCount} новых заказов и ${preview.sourceRowCount} строк позиций в организацию? Уже импортированные без изменений будут пропущены. Существующие заказы не перезаписываются.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await procurementApi<ImportResponse>("/api/procurement/orders/import", {
        method: "POST",
        body: { rows },
      });
      setNotice(result.message);
      setRows(null);
      setPreview(null);
      if (inputRef.current) inputRef.current.value = "";
      await onImported();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось выполнить импорт");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="persistent-panel persistent-import" aria-labelledby="source-order-import-title">
      <div className="persistent-panel__heading">
        <div>
          <p className="persistent-eyebrow">UPSTREAM ORDER INGESTION</p>
          <h2 id="source-order-import-title">Импорт исходных заказов</h2>
        </div>
        <a className="persistent-import__template" href="/api/procurement/orders/import/template">Скачать CSV-шаблон</a>
      </div>

      <p className="persistent-import__description">
        Загрузите CSV или XLSX. Каждая строка файла — одна позиция; строки с одинаковым externalOrderId будут объединены в один заказ. XLSX читается по первому листу.
      </p>
      <div className="persistent-import__toolbar">
        <label className="persistent-import__file">
          <span>Файл CSV / XLSX</span>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy}
            onChange={(event) => void inspectFile(event.currentTarget.files?.[0])}
          />
        </label>
        <span className="persistent-muted">До 5 МБ и 500 строк позиций. Валюта — RUB.</span>
      </div>

      <details className="persistent-import__help">
        <summary>Формат файла и правила импорта</summary>
        <p>Обязательные столбцы: externalOrderId, orderNumber, payerName, payerInn, payerAddress, itemPosition, itemName, quantity, unit. Дополнительные: orderDate (YYYY-MM-DD), currency, payerKpp, payerEmail, payerNote, unitPriceRub, supplierName, supplierSku, shippingEta.</p>
        <p>orderDate — исходная дата заказа; она сохраняется отдельно от даты импорта. Реквизиты заказа и плательщика нужно повторять в каждой строке одного заказа. Нумерация itemPosition должна быть уникальна внутри заказа. unitPriceRub указывается в рублях с точностью до копеек; если цена не указана, позиция импортируется без цены.</p>
        <p>externalOrderId и orderNumber в XLSX задавайте текстовыми ячейками, чтобы Excel не удалил ведущие нули. Повтор того же externalOrderId с теми же данными будет пропущен. Изменённые данные с уже использованным externalOrderId приводят к конфликту — импорт ничего не перезаписывает.</p>
      </details>

      {busy ? <p className="persistent-muted" role="status">Читаем и проверяем файл…</p> : null}
      {error ? <p className="persistent-message persistent-message--error" role="alert">{error}</p> : null}
      {notice ? <p className="persistent-message persistent-message--success" role="status">{notice}</p> : null}

      {preview ? (
        <div className="persistent-import__preview">
          <div className="persistent-import__summary">
            <div><span>Строк позиций</span><strong>{preview.sourceRowCount}</strong></div>
            <div><span>Новых заказов</span><strong>{preview.newOrderCount}</strong></div>
            <div><span>Повторов</span><strong>{preview.duplicateOrderCount}</strong></div>
            <div><span>Конфликтов</span><strong>{preview.conflictCount + preview.issues.length}</strong></div>
          </div>

          {preview.orders.length > 0 ? (
            <div className="persistent-import__orders" role="table" aria-label="Результат проверки заказов">
              {preview.orders.map((order) => (
                <div className="persistent-import__order" role="row" key={`${order.externalOrderId}:${order.orderNumber}`}>
                  <div><strong>№ {order.orderNumber}</strong><span>external ID: {order.externalOrderId} · {order.itemCount} поз.</span></div>
                  <div><span className={`persistent-import__status persistent-import__status--${order.status.toLowerCase()}`}>{statusLabels[order.status]}</span><small>{order.message}</small></div>
                </div>
              ))}
            </div>
          ) : null}

          {preview.issues.length > 0 ? (
            <div className="persistent-import__issues" role="alert">
              <strong>Ошибки в файле</strong>
              {preview.issues.map((issue, index) => <p key={`${issue.row}-${issue.field}-${index}`}>Строка {issue.row}, {issue.field}: {issue.message}</p>)}
            </div>
          ) : null}

          <div className="persistent-import__actions">
            <button className="persistent-button" type="button" disabled={busy || !preview.canImport} onClick={() => void commitImport()}>
              Импортировать новые заказы
            </button>
            <button className="persistent-import__cancel" type="button" disabled={busy} onClick={reset}>Сбросить файл</button>
            {!preview.canImport && preview.issues.length === 0 && preview.conflictCount === 0 ? <span className="persistent-muted">Новых заказов для импорта нет.</span> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
