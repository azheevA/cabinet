"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseOptionalInteger, procurementApi } from "../api/client";
import { calculatePostedReceiptQuantities, getReceiptPostingIssues } from "../api/receipt-helpers";

type PurchaseOrderLine = {
  id: string;
  position: number;
  productName: string;
  quantity: number;
  unit: string;
};

type PurchaseOrderForReceipts = {
  id: string;
  orderNumber: string;
  status: string;
  items: PurchaseOrderLine[];
};

type DiscrepancyKind = "SHORTAGE" | "DAMAGE" | "QUALITY" | "WRONG_ITEM" | "OTHER";
type DiscrepancyStatus = "OPEN" | "RESOLVED" | "WAIVED";
type ReceiptStatus = "DRAFT" | "POSTED" | "VOIDED";

type ReceiptDiscrepancy = {
  id: string;
  kind: DiscrepancyKind;
  quantity: number;
  description: string;
  status: DiscrepancyStatus;
  resolutionNote: string | null;
  resolvedAt: string | null;
};

type ReceiptLine = {
  id: string;
  supplierPurchaseOrderItemId: string;
  expectedQuantity: number;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  conditionNote: string | null;
  discrepancies: ReceiptDiscrepancy[];
};

type Receipt = {
  id: string;
  receiptNumber: string;
  supplierDocumentNumber: string | null;
  status: ReceiptStatus;
  receivedAt: string;
  postedAt: string | null;
  note: string | null;
  createdAt: string;
  items: ReceiptLine[];
};

type PurchaseOrderEvent = {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorReference: string | null;
  reason: string | null;
  correlationId: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
};

const EMPTY_RECEIPTS: Receipt[] = [];
const EMPTY_EVENTS: PurchaseOrderEvent[] = [];

const receiptStatusLabels: Record<ReceiptStatus, string> = {
  DRAFT: "Черновик",
  POSTED: "Проведено",
  VOIDED: "Аннулировано",
};

const discrepancyKindLabels: Record<DiscrepancyKind, string> = {
  SHORTAGE: "Недостача",
  DAMAGE: "Повреждение",
  QUALITY: "Качество",
  WRONG_ITEM: "Неверный товар",
  OTHER: "Другое",
};

const discrepancyStatusLabels: Record<DiscrepancyStatus, string> = {
  OPEN: "Открыто",
  RESOLVED: "Решено",
  WAIVED: "Списано",
};

const eventLabels: Record<string, string> = {
  CREATED: "Заказ создан",
  ISSUED: "Заказ отправлен поставщику",
  ACKNOWLEDGED: "Поставщик подтвердил заказ",
  PARTIALLY_FULFILLED: "Частичное поступление",
  FULFILLED: "Заказ полностью исполнен",
  CANCELLED: "Заказ отменён",
  SUPPLIER_REFERENCE_RECORDED: "Записан номер поставщика",
  RECEIPT_CREATED: "Создан черновик поступления",
  RECEIPT_POSTED: "Поступление проведено",
  RECEIPT_VOIDED: "Поступление аннулировано",
  DISCREPANCY_RECORDED: "Зафиксировано расхождение",
  DISCREPANCY_RESOLVED: "Расхождение обработано",
};

function parseQuantity(value: FormDataEntryValue | null, field: string): number {
  const parsed = parseOptionalInteger(value);
  if (parsed === undefined || parsed === null) {
    throw new Error(`Поле «${field}» должно быть целым числом не меньше нуля.`);
  }
  return parsed;
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function localDateTimeToIso(value: string): string | undefined {
  const normalized = value.trim();
  if (!normalized) return undefined;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function statusClass(status: string): string {
  if (status === "POSTED" || status === "RESOLVED" || status === "FULFILLED") {
    return "persistent-status persistent-status--success";
  }
  if (status === "VOIDED" || status === "WAIVED") {
    return "persistent-status persistent-status--muted";
  }
  return "persistent-status";
}



export function PurchaseOrderReceipts({
  organizationId,
  purchaseOrder,
  canManageReceipts,
  canViewAuditLog,
  onChanged,
}: {
  organizationId: string;
  purchaseOrder: PurchaseOrderForReceipts;
  canManageReceipts: boolean;
  canViewAuditLog: boolean;
  onChanged: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [busyAction, setBusyAction] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const idempotencyKey = useRef<string | null>(null);

  const receiptsQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "receipts", purchaseOrder.id],
    queryFn: () => procurementApi<{ receipts: Receipt[] }>(
      `/api/procurement/purchase-orders/${purchaseOrder.id}/receipts`,
    ),
    retry: false,
  });
  const eventsQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "purchase-order-events", purchaseOrder.id],
    queryFn: () => procurementApi<{ events: PurchaseOrderEvent[] }>(
      `/api/procurement/purchase-orders/${purchaseOrder.id}/events?limit=100`,
    ),
    enabled: canViewAuditLog,
    retry: false,
  });

  const receipts = receiptsQuery.data?.receipts ?? EMPTY_RECEIPTS;
  const events = eventsQuery.data?.events ?? EMPTY_EVENTS;
  const postedReceivedByItem = useMemo(() => calculatePostedReceiptQuantities(receipts), [receipts]);
  const draftReceiptByItem = useMemo(() => {
    const reservations = new Map<string, string>();
    for (const receipt of receipts) {
      if (receipt.status !== "DRAFT") continue;
      for (const item of receipt.items) reservations.set(item.supplierPurchaseOrderItemId, receipt.receiptNumber);
    }
    return reservations;
  }, [receipts]);

  const fullyReceivedLines = purchaseOrder.items.filter((item) =>
    (postedReceivedByItem.get(item.id) ?? 0) === item.quantity,
  ).length;

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: ["persistent-procurement", organizationId, "receipts", purchaseOrder.id],
    });
    await queryClient.invalidateQueries({
      queryKey: ["persistent-procurement", organizationId, "purchase-order-events", purchaseOrder.id],
    });
    await onChanged();
  }

  async function perform<T>(key: string, success: string, action: () => Promise<T>): Promise<T | undefined> {
    setBusyAction(key);
    setActionError("");
    setNotice("");
    try {
      const result = await action();
      await refresh();
      setNotice(success);
      return result;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Операция с поступлением не выполнена.");
      return undefined;
    } finally {
      setBusyAction("");
    }
  }

  async function createReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const items = purchaseOrder.items.flatMap((orderItem) => {
        const receivedQuantity = parseQuantity(data.get(`received-${orderItem.id}`), "Получено");
        const acceptedQuantity = parseQuantity(data.get(`accepted-${orderItem.id}`), "Принято");
        const rejectedQuantity = parseQuantity(data.get(`rejected-${orderItem.id}`), "Отклонено");
        if (acceptedQuantity + rejectedQuantity !== receivedQuantity) {
          throw new Error(`Для позиции №${orderItem.position} сумма принятого и отклонённого количества должна равняться полученному.`);
        }
        if (receivedQuantity === 0) return [];
        const outstanding = orderItem.quantity - (postedReceivedByItem.get(orderItem.id) ?? 0);
        if (receivedQuantity > outstanding) {
          throw new Error(`Для позиции №${orderItem.position} осталось получить ${outstanding} ${orderItem.unit}.`);
        }
        return [{
          supplierPurchaseOrderItemId: orderItem.id,
          receivedQuantity,
          acceptedQuantity,
          rejectedQuantity,
          conditionNote: String(data.get(`condition-${orderItem.id}`) ?? "").trim() || null,
        }];
      });
      if (items.length === 0) throw new Error("Укажите полученное количество хотя бы по одной позиции.");

      const key = idempotencyKey.current ?? window.crypto.randomUUID();
      idempotencyKey.current = key;
      const result = await perform("receipt-create", "Черновик поступления создан. Проверьте расхождения перед проведением.", () =>
        procurementApi<{ receipt: { receiptId: string; receiptNumber: string; receiptStatus: ReceiptStatus; created: boolean } }>(
          `/api/procurement/purchase-orders/${purchaseOrder.id}/receipts`,
          {
            method: "POST",
            body: {
              idempotencyKey: key,
              supplierDocumentNumber: String(data.get("supplierDocumentNumber") ?? "").trim() || null,
              receivedAt: localDateTimeToIso(String(data.get("receivedAt") ?? "")),
              note: String(data.get("note") ?? "").trim() || null,
              items,
            },
          },
        ),
      );
      if (result) {
        idempotencyKey.current = null;
        form.reset();
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Проверьте строки поступления.");
    }
  }

  async function updateReceipt(event: FormEvent<HTMLFormElement>, receiptId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await perform("receipt-meta", "Данные черновика обновлены.", () =>
      procurementApi(`/api/procurement/receipts/${receiptId}`, {
        method: "PATCH",
        body: {
          supplierDocumentNumber: String(data.get("supplierDocumentNumber") ?? "").trim() || null,
          receivedAt: localDateTimeToIso(String(data.get("receivedAt") ?? "")),
          note: String(data.get("note") ?? "").trim() || null,
        },
      }),
    );
  }

  async function updateReceiptItem(event: FormEvent<HTMLFormElement>, receiptId: string, itemId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const receivedQuantity = parseQuantity(data.get("receivedQuantity"), "Получено");
      const acceptedQuantity = parseQuantity(data.get("acceptedQuantity"), "Принято");
      const rejectedQuantity = parseQuantity(data.get("rejectedQuantity"), "Отклонено");
      if (acceptedQuantity + rejectedQuantity !== receivedQuantity) {
        throw new Error("Принятое и отклонённое количество должно равняться полученному.");
      }
      await perform("receipt-item", "Строка поступления обновлена.", () =>
        procurementApi(`/api/procurement/receipts/${receiptId}/items/${itemId}`, {
          method: "PATCH",
          body: {
            receivedQuantity,
            acceptedQuantity,
            rejectedQuantity,
            conditionNote: String(data.get("conditionNote") ?? "").trim() || null,
          },
        }),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Проверьте количество.");
    }
  }

  async function addReceiptItem(event: FormEvent<HTMLFormElement>, receiptId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const supplierPurchaseOrderItemId = String(data.get("supplierPurchaseOrderItemId") ?? "");
      const receivedQuantity = parseQuantity(data.get("receivedQuantity"), "Получено");
      const acceptedQuantity = parseQuantity(data.get("acceptedQuantity"), "Принято");
      const rejectedQuantity = parseQuantity(data.get("rejectedQuantity"), "Отклонено");
      if (acceptedQuantity + rejectedQuantity !== receivedQuantity) {
        throw new Error("Принятое и отклонённое количество должно равняться полученному.");
      }
      await perform("receipt-add-item", "Строка добавлена в черновик.", () =>
        procurementApi(`/api/procurement/receipts/${receiptId}/items`, {
          method: "POST",
          body: {
            supplierPurchaseOrderItemId,
            receivedQuantity,
            acceptedQuantity,
            rejectedQuantity,
            conditionNote: String(data.get("conditionNote") ?? "").trim() || null,
          },
        }),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Проверьте строку поступления.");
    }
  }

  async function removeReceiptItem(receiptId: string, itemId: string) {
    const confirmed = window.confirm("Удалить строку из черновика поступления?");
    if (!confirmed) return;
    await perform("receipt-remove-item", "Строка удалена из черновика.", () =>
      procurementApi(`/api/procurement/receipts/${receiptId}/items/${itemId}`, { method: "DELETE" }),
    );
  }

  async function createDiscrepancy(event: FormEvent<HTMLFormElement>, receiptId: string, receiptItemId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const quantity = parseQuantity(data.get("quantity"), "Количество расхождения");
      if (quantity <= 0) throw new Error("Количество расхождения должно быть больше нуля.");
      await perform("discrepancy-create", "Расхождение зафиксировано в журнале заказа.", () =>
        procurementApi(`/api/procurement/receipts/${receiptId}/discrepancies`, {
          method: "POST",
          body: {
            supplierReceiptItemId: receiptItemId,
            kind: String(data.get("kind") ?? ""),
            quantity,
            description: String(data.get("description") ?? "").trim(),
          },
        }),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Проверьте расхождение.");
    }
  }

  async function removeDiscrepancy(discrepancyId: string) {
    const confirmed = window.confirm("Удалить расхождение из черновика? После проведения факты изменить нельзя.");
    if (!confirmed) return;
    await perform("discrepancy-remove", "Расхождение удалено из черновика.", () =>
      procurementApi(`/api/procurement/discrepancies/${discrepancyId}`, { method: "DELETE" }),
    );
  }

  async function resolveDiscrepancy(event: FormEvent<HTMLFormElement>, discrepancyId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const resolutionNote = String(data.get("resolutionNote") ?? "").trim();
    if (!resolutionNote) {
      setActionError("Укажите, как обработано расхождение.");
      return;
    }
    await perform("discrepancy-resolve", "Расхождение обработано; факт и результат сохранены в истории.", () =>
      procurementApi(`/api/procurement/discrepancies/${discrepancyId}`, {
        method: "PATCH",
        body: {
          status: String(data.get("status") ?? "RESOLVED"),
          resolutionNote,
        },
      }),
    );
  }

  async function postReceipt(receipt: Receipt, reason: string) {
    const issues = getReceiptPostingIssues(receipt.items);
    if (issues.length > 0) {
      setActionError(issues.join(" "));
      return;
    }
    await perform("receipt-post", "Поступление проведено. Fulfillment заказа пересчитан PostgreSQL.", () =>
      procurementApi(`/api/procurement/receipts/${receipt.id}/post`, {
        method: "POST",
        body: { reason: reason.trim() || undefined },
      }),
    );
  }

  async function voidReceipt(receipt: Receipt) {
    const reason = window.prompt(`Причина аннулирования черновика ${receipt.receiptNumber}:`);
    if (reason === null) return;
    if (!reason.trim()) {
      setActionError("Для аннулирования укажите причину.");
      return;
    }
    const confirmed = window.confirm(`Аннулировать черновик ${receipt.receiptNumber}? Действие останется в истории заказа.`);
    if (!confirmed) return;
    await perform("receipt-void", "Черновик аннулирован; событие сохранено в истории.", () =>
      procurementApi(`/api/procurement/receipts/${receipt.id}/void`, {
        method: "POST",
        body: { reason: reason.trim() },
      }),
    );
  }

  const canCreateReceipt = canManageReceipts && ["ACKNOWLEDGED", "PARTIALLY_FULFILLED"].includes(purchaseOrder.status);
  const receiptQueryError = receiptsQuery.error instanceof Error ? receiptsQuery.error.message : "";
  const eventsQueryError = eventsQuery.error instanceof Error ? eventsQuery.error.message : "";

  return (
    <section className="persistent-receipt-workspace" aria-label={`Поступления по заказу ${purchaseOrder.orderNumber}`}>
      <div className="persistent-receipt-summary">
        <div><span>Полностью получено строк</span><strong>{fullyReceivedLines} / {purchaseOrder.items.length}</strong></div>
        <div><span>Поступлений</span><strong>{receipts.length}</strong></div>
      </div>

      {actionError ? <p className="persistent-message persistent-message--error" role="alert">{actionError}</p> : null}
      {notice ? <p className="persistent-message persistent-message--success" role="status">{notice}</p> : null}
      {receiptQueryError ? <p className="persistent-message persistent-message--error" role="alert">{receiptQueryError}</p> : null}

      <div className="persistent-fulfillment-list">
        {purchaseOrder.items.map((orderItem) => {
          const received = postedReceivedByItem.get(orderItem.id) ?? 0;
          const remaining = Math.max(0, orderItem.quantity - received);
          return (
            <div key={orderItem.id}>
              <span>#{orderItem.position} · {orderItem.productName}</span>
              <strong>{received} / {orderItem.quantity} {orderItem.unit}</strong>
              <small>{remaining > 0 ? `Остаток ${remaining} ${orderItem.unit}` : "Получено полностью"}</small>
            </div>
          );
        })}
      </div>

      {receiptsQuery.isLoading ? <p className="persistent-muted">Загружаем поступления…</p> : receipts.length === 0 ? (
        <p className="persistent-muted">Поступлений пока нет.</p>
      ) : (
        <div className="persistent-receipt-list">
          {receipts.map((receipt) => {
            const issues = getReceiptPostingIssues(receipt.items);
            const lineByOrderItem = new Map(receipt.items.map((item) => [item.supplierPurchaseOrderItemId, item]));
            const availableToAdd = purchaseOrder.items.filter((item) =>
              !lineByOrderItem.has(item.id) &&
              !draftReceiptByItem.has(item.id) &&
              (item.quantity - (postedReceivedByItem.get(item.id) ?? 0)) > 0,
            );
            return (
              <details className="persistent-receipt" key={receipt.id} open={receipt.status === "DRAFT"}>
                <summary className="persistent-receipt__summary">
                  <span><strong>{receipt.receiptNumber}</strong><small>{receipt.supplierDocumentNumber ? `Документ поставщика ${receipt.supplierDocumentNumber}` : "Документ поставщика не указан"}</small></span>
                  <span className={statusClass(receipt.status)}>{receiptStatusLabels[receipt.status]}</span>
                </summary>
                <div className="persistent-receipt__body">
                  <p className="persistent-muted">Дата поступления: {new Date(receipt.receivedAt).toLocaleString("ru-RU")}{receipt.postedAt ? ` · Проведено: ${new Date(receipt.postedAt).toLocaleString("ru-RU")}` : ""}</p>
                  {receipt.note ? <p className="persistent-muted">{receipt.note}</p> : null}

                  {receipt.status === "DRAFT" && canManageReceipts ? (
                    <form className="persistent-form-grid" onSubmit={(event) => void updateReceipt(event, receipt.id)}>
                      <label>Документ поставщика<input name="supplierDocumentNumber" maxLength={120} defaultValue={receipt.supplierDocumentNumber ?? ""} /></label>
                      <label>Дата поступления<input name="receivedAt" type="datetime-local" defaultValue={toLocalDateTimeInput(receipt.receivedAt)} /></label>
                      <label>Примечание<input name="note" maxLength={2000} defaultValue={receipt.note ?? ""} /></label>
                      <button className="persistent-button" type="submit" disabled={Boolean(busyAction)}>Сохранить данные черновика</button>
                    </form>
                  ) : null}

                  <div className="persistent-receipt-lines">
                    {receipt.items.map((item) => {
                      const orderItem = purchaseOrder.items.find((candidate) => candidate.id === item.supplierPurchaseOrderItemId);
                      const shortage = Math.max(0, item.expectedQuantity - item.receivedQuantity);
                      const availableKinds = (Object.keys(discrepancyKindLabels) as DiscrepancyKind[])
                        .filter((kind) => !item.discrepancies.some((entry) => entry.kind === kind));
                      return (
                        <article className="persistent-receipt-line" key={item.id}>
                          <div className="persistent-receipt-line__heading">
                            <strong>{orderItem ? `#${orderItem.position} · ${orderItem.productName}` : "Строка заказа"}</strong>
                            <span>Ожидалось на момент создания: {item.expectedQuantity} {orderItem?.unit ?? ""}</span>
                          </div>
                          <div className="persistent-receipt-line__facts">
                            <span>Получено: <strong>{item.receivedQuantity}</strong></span>
                            <span>Принято: <strong>{item.acceptedQuantity}</strong></span>
                            <span>Отклонено: <strong>{item.rejectedQuantity}</strong></span>
                            {shortage > 0 ? <span className="persistent-receipt-line__warning">Недостача: {shortage}</span> : null}
                          </div>
                          {item.conditionNote ? <p className="persistent-muted">Состояние: {item.conditionNote}</p> : null}

                          {receipt.status === "DRAFT" && canManageReceipts ? (
                            <>
                              <form className="persistent-form-grid persistent-form-grid--receipt-line" onSubmit={(event) => void updateReceiptItem(event, receipt.id, item.id)}>
                                <label>Получено<input name="receivedQuantity" type="number" min="0" max={item.expectedQuantity} step="1" required defaultValue={item.receivedQuantity} /></label>
                                <label>Принято<input name="acceptedQuantity" type="number" min="0" step="1" required defaultValue={item.acceptedQuantity} /></label>
                                <label>Отклонено<input name="rejectedQuantity" type="number" min="0" step="1" required defaultValue={item.rejectedQuantity} /></label>
                                <label className="persistent-form-grid__wide">Состояние / примечание<input name="conditionNote" maxLength={1000} defaultValue={item.conditionNote ?? ""} /></label>
                                <button className="persistent-button" type="submit" disabled={Boolean(busyAction)}>Сохранить строку</button>
                                <button className="persistent-link-button" type="button" disabled={Boolean(busyAction)} onClick={() => void removeReceiptItem(receipt.id, item.id)}>Удалить строку</button>
                              </form>
                              {availableKinds.length > 0 ? (
                                <details className="persistent-details">
                                  <summary>Зафиксировать расхождение</summary>
                                  <form className="persistent-form-grid persistent-form-grid--receipt-line" onSubmit={(event) => void createDiscrepancy(event, receipt.id, item.id)}>
                                    <label>Тип<select name="kind" defaultValue={shortage > 0 && availableKinds.includes("SHORTAGE") ? "SHORTAGE" : availableKinds[0]}>{availableKinds.map((kind) => <option key={kind} value={kind}>{discrepancyKindLabels[kind]}</option>)}</select></label>
                                    <label>Количество<input name="quantity" type="number" min="1" max={item.expectedQuantity} step="1" required defaultValue={shortage > 0 ? shortage : item.rejectedQuantity > 0 ? item.rejectedQuantity : 1} /></label>
                                    <label className="persistent-form-grid__wide">Описание<input name="description" required maxLength={2000} placeholder="Опишите обнаруженное расхождение" /></label>
                                    <button className="persistent-button" type="submit" disabled={Boolean(busyAction)}>Сохранить расхождение</button>
                                  </form>
                                  {shortage > 0 ? <p className="persistent-muted">Для проведения недостача должна быть зафиксирована ровно в количестве {shortage}.</p> : null}
                                </details>
                              ) : null}
                            </>
                          ) : null}

                          {item.discrepancies.length > 0 ? (
                            <div className="persistent-discrepancy-list">
                              {item.discrepancies.map((discrepancy) => (
                                <div className="persistent-discrepancy" key={discrepancy.id}>
                                  <div><strong>{discrepancyKindLabels[discrepancy.kind]} · {discrepancy.quantity}</strong><span>{discrepancy.description}</span></div>
                                  <span className={statusClass(discrepancy.status)}>{discrepancyStatusLabels[discrepancy.status]}</span>
                                  {discrepancy.resolutionNote ? <p className="persistent-muted">Решение: {discrepancy.resolutionNote}</p> : null}
                                  {receipt.status === "DRAFT" && canManageReceipts ? (
                                    <button className="persistent-link-button" type="button" disabled={Boolean(busyAction)} onClick={() => void removeDiscrepancy(discrepancy.id)}>Удалить из черновика</button>
                                  ) : null}
                                  {receipt.status === "POSTED" && discrepancy.status === "OPEN" && canManageReceipts ? (
                                    <form className="persistent-inline-form" onSubmit={(event) => void resolveDiscrepancy(event, discrepancy.id)}>
                                      <label>Результат<select name="status" defaultValue="RESOLVED"><option value="RESOLVED">Решено</option><option value="WAIVED">Списано</option></select></label>
                                      <label>Комментарий к решению<input name="resolutionNote" required maxLength={2000} /></label>
                                      <button className="persistent-button" type="submit" disabled={Boolean(busyAction)}>Обработать</button>
                                    </form>
                                  ) : null}
                                  {receipt.status === "DRAFT" && discrepancy.status === "OPEN" ? <p className="persistent-muted">Решение станет доступно после проведения поступления.</p> : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>

                  {receipt.status === "DRAFT" && canManageReceipts && availableToAdd.length > 0 ? (
                    <details className="persistent-details">
                      <summary>Добавить строку в поступление</summary>
                      <form className="persistent-form-grid persistent-form-grid--receipt-line" onSubmit={(event) => void addReceiptItem(event, receipt.id)}>
                        <label className="persistent-form-grid__wide">Строка заказа<select name="supplierPurchaseOrderItemId" required defaultValue=""><option value="" disabled>Выберите строку</option>{availableToAdd.map((item) => <option key={item.id} value={item.id}>#{item.position} · {item.productName} · осталось {item.quantity - (postedReceivedByItem.get(item.id) ?? 0)} {item.unit}</option>)}</select></label>
                        <label>Получено<input name="receivedQuantity" type="number" min="0" step="1" required defaultValue="0" /></label>
                        <label>Принято<input name="acceptedQuantity" type="number" min="0" step="1" required defaultValue="0" /></label>
                        <label>Отклонено<input name="rejectedQuantity" type="number" min="0" step="1" required defaultValue="0" /></label>
                        <label className="persistent-form-grid__wide">Состояние / примечание<input name="conditionNote" maxLength={1000} /></label>
                        <button className="persistent-button" type="submit" disabled={Boolean(busyAction)}>Добавить строку</button>
                      </form>
                    </details>
                  ) : null}

                  {receipt.status === "DRAFT" && canManageReceipts ? (
                    <div className="persistent-receipt-actions">
                      <form className="persistent-inline-form" onSubmit={(event) => {
                        event.preventDefault();
                        const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
                        void postReceipt(receipt, reason);
                      }}>
                        <label>Примечание к проведению<input name="reason" maxLength={1000} placeholder="Например: приёмка по накладной" /></label>
                        <button className="persistent-button" type="submit" disabled={Boolean(busyAction) || issues.length > 0}>Провести поступление</button>
                      </form>
                      <button className="persistent-link-button" type="button" disabled={Boolean(busyAction)} onClick={() => void voidReceipt(receipt)}>Аннулировать черновик</button>
                      {issues.length > 0 ? <ul className="persistent-validation-list">{issues.slice(0, 5).map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}
                    </div>
                  ) : null}
                </div>
              </details>
            );
          })}
        </div>
      )}

      {canCreateReceipt ? (
        <details className="persistent-details">
          <summary>Создать поступление</summary>
          <p className="persistent-muted">Создавайте документ по фактически прибывшим строкам. Для частичной поставки указывайте только строки, которые есть в этой партии. Ожидаемое количество по каждой строке сервер рассчитает с учётом уже проведённых поступлений.</p>
          <form className="persistent-form-grid persistent-form-grid--receipt-create" onSubmit={(event) => void createReceipt(event)}>
            <label>Номер документа поставщика<input name="supplierDocumentNumber" maxLength={120} /></label>
            <label>Дата поступления<input name="receivedAt" type="datetime-local" /></label>
            <label>Примечание<input name="note" maxLength={2000} /></label>
            <div className="persistent-receipt-create-lines">
              {purchaseOrder.items.map((item) => {
                const remaining = Math.max(0, item.quantity - (postedReceivedByItem.get(item.id) ?? 0));
                const reservedBy = draftReceiptByItem.get(item.id);
                const available = remaining > 0 && !reservedBy;
                return (
                  <div className="persistent-receipt-create-line" key={item.id}>
                    <strong>#{item.position} · {item.productName}</strong>
                    <span>Заказано {item.quantity} {item.unit} · осталось {remaining} {item.unit}</span>
                    {reservedBy ? <small>Зарезервировано черновиком {reservedBy}</small> : null}
                    <label>Получено<input name={`received-${item.id}`} type="number" min="0" max={remaining} step="1" defaultValue="0" disabled={!available} /></label>
                    <label>Принято<input name={`accepted-${item.id}`} type="number" min="0" max={remaining} step="1" defaultValue="0" disabled={!available} /></label>
                    <label>Отклонено<input name={`rejected-${item.id}`} type="number" min="0" max={remaining} step="1" defaultValue="0" disabled={!available} /></label>
                    <label className="persistent-form-grid__wide">Примечание о состоянии<input name={`condition-${item.id}`} maxLength={1000} disabled={!available} /></label>
                  </div>
                );
              })}
            </div>
            <button className="persistent-button" type="submit" disabled={Boolean(busyAction) || receiptsQuery.isLoading}>Создать черновик поступления</button>
          </form>
        </details>
      ) : (
        <p className="persistent-muted">Создавать и изменять поступления могут только участники с правом manage_receipts. Просмотр доступен всем участникам с правом view_procurement.</p>
      )}

      {canViewAuditLog ? (
        <details className="persistent-details">
          <summary>История событий заказа ({events.length})</summary>
          {eventsQuery.isLoading ? <p className="persistent-muted">Загружаем журнал событий…</p> : eventsQueryError ? (
            <p className="persistent-message persistent-message--error" role="alert">{eventsQueryError}</p>
          ) : events.length === 0 ? <p className="persistent-muted">Событий пока нет.</p> : (
            <ol className="persistent-event-list">
              {events.map((event) => (
                <li key={event.id}>
                  <div><strong>{eventLabels[event.eventType] ?? event.eventType}</strong><span>{new Date(event.occurredAt).toLocaleString("ru-RU")}</span></div>
                  {event.fromStatus || event.toStatus ? <small>{event.fromStatus ?? "—"} → {event.toStatus ?? "—"}</small> : null}
                  {event.reason ? <p>{event.reason}</p> : null}
                  {event.actorReference ? <small>Автор: {event.actorReference}</small> : null}
                </li>
              ))}
            </ol>
          )}
        </details>
      ) : null}
    </section>
  );
}
