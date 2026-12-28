"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { Capability } from "@/shared/lib/auth/policy";
import { formatKopecks, parseOptionalInteger, parseRublesToKopecks, procurementApi } from "../api/client";
import { PurchaseOrderReceipts } from "./purchase-order-receipts";
import { OrderImportPanel } from "./order-import-panel";

type ProcurementStatus = "DRAFT" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
type Compatibility = "CONFIRMED" | "REVIEW_REQUIRED";
type Supplier = {
  id: string;
  name: string;
  inn: string | null;
  kpp: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
};
type RequestSummary = {
  id: string;
  orderId: string;
  cycleNumber: number;
  status: ProcurementStatus;
  createdAt: string;
  order: { number: string; processingStatus: string; paymentStatus: string; currency: string };
  _count: { items: number; supplierPurchaseOrders: number };
};
type SourceOrder = {
  id: string;
  number: string;
  externalSource: string | null;
  externalId: string | null;
  sourceOrderDate: string | null;
  currency: string;
  processingStatus: string;
  paymentStatus: string;
  createdAt: string;
  itemCount: number;
  latestCycle: { id: string; cycleNumber: number; status: ProcurementStatus } | null;
};
type OfferRevision = {
  id: string;
  revisionNumber: number;
  productName: string;
  supplierSku: string | null;
  unitPriceKopecks: number;
  availableQuantity: number | null;
  minOrderQuantity: number | null;
  shippingEta: string;
  validityDays: number | null;
  compatibility: Compatibility;
  recommendation?: string | null;
  createdAt: string;
};
type SupplierOffer = {
  id: string;
  supplierId: string;
  status: "ACTIVE" | "WITHDRAWN";
  supplier: { id: string; name: string };
  revisions: OfferRevision[];
  allocations: Array<{ id: string; quantity: number; offerRevisionId: string }>;
};
type RequestItem = {
  id: string;
  position: number;
  sourceOrderItemId: string;
  clientName: string;
  requestedQuantity: number;
  unit: string;
  supplierOffers: SupplierOffer[];
};
type RequestDetail = {
  procurementRequest: {
    id: string;
    orderId: string;
    cycleNumber: number;
    status: ProcurementStatus;
    order: { number: string; currency: string; processingStatus: string; paymentStatus: string };
    items: RequestItem[];
  };
};
type Allocation = {
  id: string;
  procurementRequestItemId: string;
  supplierOfferId: string;
  offerRevisionId: string;
  quantity: number;
  supplierOffer: {
    id: string;
    status: string;
    supplier: { id: string; name: string };
    procurementRequestItem: { id: string; position: number; clientName: string; requestedQuantity: number; unit: string };
  };
  offerRevision: { id: string; revisionNumber: number; productName: string; unitPriceKopecks: number; shippingEta: string; compatibility: Compatibility };
};
type PurchaseOrder = {
  id: string;
  orderNumber: string;
  status: string;
  currency: string;
  supplierName: string;
  supplierReference: string | null;
  totalKopecks: string;
  procurementRequestId: string;
  items: Array<{ id: string; position: number; clientName: string; productName: string; quantity: number; unit: string; unitPriceKopecks: number; lineTotalKopecks: string; shippingEta: string }>;
  _count: { receipts: number; events: number };
};

const EMPTY_REQUESTS: RequestSummary[] = [];
const EMPTY_ALLOCATIONS: Allocation[] = [];

const statusLabels: Record<ProcurementStatus, string> = {
  DRAFT: "Черновик",
  IN_PROGRESS: "В работе",
  COMPLETED: "Завершён",
  CANCELLED: "Отменён",
};

function formValue(data: FormData, key: string): string {
  return String(data.get(key) ?? "").trim();
}

function formatSourceOrderDate(sourceOrderDate: string | null, createdAt: string): string {
  if (sourceOrderDate) {
    return new Date(sourceOrderDate).toLocaleDateString("ru-RU", { timeZone: "UTC" });
  }
  return new Date(createdAt).toLocaleDateString("ru-RU");
}

function statusClass(status: string): string {
  if (status === "COMPLETED" || status === "FULFILLED" || status === "ACKNOWLEDGED") return "persistent-status persistent-status--success";
  if (status === "CANCELLED" || status === "VOIDED") return "persistent-status persistent-status--muted";
  return "persistent-status";
}

function QueryError({ message }: { message: string }) {
  return <p className="persistent-message persistent-message--error" role="alert">{message}</p>;
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="persistent-empty">
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}

export function PersistentProcurementWorkspace({
  organizationId,
  organizationName,
  role,
  capabilities,
}: {
  organizationId: string;
  organizationName: string;
  role: string;
  capabilities: readonly Capability[];
}) {
  const queryClient = useQueryClient();
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [pendingAction, setPendingAction] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const canCreateRequests = capabilities.includes("create_procurement_requests");
  const canImportOrders = capabilities.includes("import_source_orders");
  const canManageSuppliers = capabilities.includes("manage_suppliers");
  const canManageOffers = capabilities.includes("manage_offers");
  const canAllocate = capabilities.includes("allocate_procurement");
  const canManagePurchaseOrders = capabilities.includes("manage_purchase_orders");
  const canManageReceipts = capabilities.includes("manage_receipts");
  const canViewAuditLog = capabilities.includes("view_audit_log");

  const requestsQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "requests"],
    queryFn: () => procurementApi<{ requests: RequestSummary[] }>("/api/procurement/requests"),
    retry: false,
  });
  const ordersQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "source-orders"],
    queryFn: () => procurementApi<{ orders: SourceOrder[] }>("/api/procurement/orders"),
    retry: false,
  });
  const suppliersQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "suppliers"],
    queryFn: () => procurementApi<{ suppliers: Supplier[] }>("/api/procurement/suppliers"),
    retry: false,
  });
  const requestDetailQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "request", selectedRequestId],
    queryFn: () => procurementApi<RequestDetail>(`/api/procurement/requests/${selectedRequestId}`),
    enabled: Boolean(selectedRequestId),
    retry: false,
  });
  const allocationsQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "allocations", selectedRequestId],
    queryFn: () => procurementApi<{ allocations: Allocation[] }>(`/api/procurement/allocations?procurementRequestId=${encodeURIComponent(selectedRequestId)}`),
    enabled: Boolean(selectedRequestId),
    retry: false,
  });
  const purchaseOrdersQuery = useQuery({
    queryKey: ["persistent-procurement", organizationId, "purchase-orders", selectedRequestId],
    queryFn: () => procurementApi<{ purchaseOrders: PurchaseOrder[] }>(`/api/procurement/purchase-orders?procurementRequestId=${encodeURIComponent(selectedRequestId)}`),
    enabled: Boolean(selectedRequestId),
    retry: false,
  });

  const requests = requestsQuery.data?.requests ?? EMPTY_REQUESTS;
  const sourceOrders = ordersQuery.data?.orders ?? [];
  const suppliers = suppliersQuery.data?.suppliers ?? [];
  const selectedSummary = requests.find((request) => request.id === selectedRequestId) ?? null;
  const detail = requestDetailQuery.data?.procurementRequest ?? null;
  const allocations = allocationsQuery.data?.allocations ?? EMPTY_ALLOCATIONS;
  const purchaseOrders = purchaseOrdersQuery.data?.purchaseOrders ?? [];
  const requestIsOpen = detail?.status === "DRAFT" || detail?.status === "IN_PROGRESS";

  useEffect(() => {
    if (requests.length === 0) {
      if (selectedRequestId) setSelectedRequestId("");
      return;
    }
    if (!selectedRequestId || !requests.some((request) => request.id === selectedRequestId)) {
      setSelectedRequestId(requests[0].id);
    }
  }, [requests, selectedRequestId]);

  const allocationTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const allocation of allocations) {
      totals.set(
        allocation.procurementRequestItemId,
        (totals.get(allocation.procurementRequestItemId) ?? 0) + allocation.quantity,
      );
    }
    return totals;
  }, [allocations]);
  const fullyAllocatedItemCount = detail?.items.reduce((count, item) =>
    count + ((allocationTotals.get(item.id) ?? 0) === item.requestedQuantity ? 1 : 0),
  0) ?? 0;
  const allFullyAllocated = Boolean(detail && detail.items.length > 0 && fullyAllocatedItemCount === detail.items.length);
  const totalCommittedKopecks = allocations.reduce(
    (sum, allocation) => sum + BigInt(allocation.offerRevision.unitPriceKopecks) * BigInt(allocation.quantity),
    BigInt(0),
  );

  async function invalidateWorkspace() {
    await queryClient.invalidateQueries({ queryKey: ["persistent-procurement", organizationId] });
  }

  async function perform<T>(key: string, successMessage: string, action: () => Promise<T>): Promise<T | undefined> {
    setPendingAction(key);
    setActionError("");
    setNotice("");
    try {
      const result = await action();
      await invalidateWorkspace();
      setNotice(successMessage);
      return result;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Операция не выполнена.");
      return undefined;
    } finally {
      setPendingAction("");
    }
  }

  async function createCycle(order: SourceOrder) {
    const previousCycle = order.latestCycle;
    if (previousCycle) {
      const approved = window.confirm(
        `У заявки №${order.number} уже был цикл №${previousCycle.cycleNumber} (${statusLabels[previousCycle.status]}). Новый цикл создаст снимок всех текущих позиций исходного заказа. Продолжить?`,
      );
      if (!approved) return;
    }
    const result = await perform("cycle", "Закупочный цикл создан. Снимки позиций загружены из исходного заказа.", () =>
      procurementApi<{ procurementRequest: { id: string } }>("/api/procurement/requests", {
        method: "POST",
        body: { orderId: order.id, ...(previousCycle ? { confirmRepeat: true } : {}) },
      }),
    );
    if (result?.procurementRequest.id) setSelectedRequestId(result.procurementRequest.id);
  }

  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = formValue(data, "name");
    if (!name) return setActionError("Укажите название поставщика.");
    const result = await perform("supplier", "Поставщик добавлен в справочник организации.", () =>
      procurementApi<{ supplier: Supplier }>("/api/procurement/suppliers", {
        method: "POST",
        body: {
          name,
          inn: formValue(data, "inn") || null,
          kpp: formValue(data, "kpp") || null,
          address: formValue(data, "address") || null,
          email: formValue(data, "email") || null,
          phone: formValue(data, "phone") || null,
        },
      }),
    );
    if (result) form.reset();
  }

  async function createOffer(event: FormEvent<HTMLFormElement>, item: RequestItem) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const price = parseRublesToKopecks(formValue(data, "unitPrice"));
    const availableQuantity = parseOptionalInteger(data.get("availableQuantity"));
    const minOrderQuantity = parseOptionalInteger(data.get("minOrderQuantity"));
    const validityDays = parseOptionalInteger(data.get("validityDays"));
    if (price === null) return setActionError("Укажите цену в рублях с точностью до копеек.");
    if (availableQuantity === undefined || minOrderQuantity === undefined || validityDays === undefined) {
      return setActionError("Остаток, минимальная партия и срок действия должны быть целыми числами.");
    }
    const supplierId = formValue(data, "supplierId");
    if (!supplierId) return setActionError("Выберите поставщика.");
    const result = await perform("offer", "Предложение сохранено в закупочном цикле.", () =>
      procurementApi("/api/procurement/offers", {
        method: "POST",
        body: {
          procurementRequestItemId: item.id,
          supplierId,
          productName: formValue(data, "productName"),
          supplierSku: formValue(data, "supplierSku") || null,
          unitPriceKopecks: price,
          availableQuantity,
          minOrderQuantity,
          shippingEta: formValue(data, "shippingEta"),
          validityDays,
          compatibility: formValue(data, "compatibility"),
          recommendation: formValue(data, "recommendation") || null,
        },
      }),
    );
    if (result) form.reset();
  }

  async function createRevision(event: FormEvent<HTMLFormElement>, offerId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const price = parseRublesToKopecks(formValue(data, "unitPrice"));
    const availableQuantity = parseOptionalInteger(data.get("availableQuantity"));
    const minOrderQuantity = parseOptionalInteger(data.get("minOrderQuantity"));
    const validityDays = parseOptionalInteger(data.get("validityDays"));
    if (price === null) return setActionError("Укажите цену в рублях с точностью до копеек.");
    if (availableQuantity === undefined || minOrderQuantity === undefined || validityDays === undefined) {
      return setActionError("Остаток, минимальная партия и срок действия должны быть целыми числами.");
    }
    const result = await perform("revision", "Новая редакция предложения сохранена. Предыдущие условия остаются в истории.", () =>
      procurementApi(`/api/procurement/offers/${offerId}/revisions`, {
        method: "POST",
        body: {
          productName: formValue(data, "productName"),
          supplierSku: formValue(data, "supplierSku") || null,
          unitPriceKopecks: price,
          availableQuantity,
          minOrderQuantity,
          shippingEta: formValue(data, "shippingEta"),
          validityDays,
          compatibility: formValue(data, "compatibility"),
          recommendation: formValue(data, "recommendation") || null,
        },
      }),
    );
    if (result) form.reset();
  }

  async function createAllocation(item: RequestItem, offer: SupplierOffer, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const latest = offer.revisions[0];
    if (!latest) return setActionError("У предложения отсутствует редакция условий.");
    const form = new FormData(formElement);
    const quantity = parseOptionalInteger(form.get("quantity"));
    if (quantity === undefined || quantity === null || quantity <= 0) {
      return setActionError("Укажите положительное целое количество.");
    }
    const result = await perform("allocation", "Распределение сохранено в PostgreSQL.", () =>
      procurementApi("/api/procurement/allocations", {
        method: "POST",
        body: {
          procurementRequestItemId: item.id,
          supplierOfferId: offer.id,
          offerRevisionId: latest.id,
          quantity,
        },
      }),
    );
    if (result) formElement.reset();
  }

  async function removeAllocation(allocationId: string) {
    await perform("allocation-remove", "Распределение удалено.", () =>
      procurementApi(`/api/procurement/allocations/${allocationId}`, { method: "DELETE" }),
    );
  }

  async function generatePurchaseOrders() {
    await perform("generate", "Заказы поставщикам сформированы и сохранены.", () =>
      procurementApi("/api/procurement/purchase-orders/generate", {
        method: "POST",
        body: { procurementRequestId: selectedRequestId },
      }),
    );
  }

  async function transitionPurchaseOrder(purchaseOrderId: string, status: "ISSUED" | "ACKNOWLEDGED") {
    await perform("po-status", "Статус заказа поставщику обновлён.", () =>
      procurementApi(`/api/procurement/purchase-orders/${purchaseOrderId}/status`, {
        method: "POST",
        body: { status },
      }),
    );
  }

  async function recordSupplierReference(event: FormEvent<HTMLFormElement>, purchaseOrderId: string) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const data = new FormData(formElement);
    const supplierReference = formValue(data, "supplierReference");
    if (!supplierReference) return setActionError("Укажите номер подтверждения поставщика.");
    const result = await perform("po-reference", "Номер поставщика сохранён.", () =>
      procurementApi(`/api/procurement/purchase-orders/${purchaseOrderId}`, {
        method: "PATCH",
        body: { supplierReference },
      }),
    );
    if (result) formElement.reset();
  }

  const queryError = [
    requestsQuery.error,
    ordersQuery.error,
    suppliersQuery.error,
    requestDetailQuery.error,
    allocationsQuery.error,
    purchaseOrdersQuery.error,
  ].find(Boolean);
  const loading = requestsQuery.isLoading || ordersQuery.isLoading || suppliersQuery.isLoading;

  return (
    <main className="persistent-page">
      <header className="persistent-header">
        <div>
          <p className="persistent-eyebrow">BUYER CABINET / PROCUREMENT</p>
          <h1>Рабочее пространство закупок</h1>
          <p>Постоянные закупочные циклы и коммерческие данные организации.</p>
        </div>
        <div className="persistent-header__meta">
          <span>{organizationName}</span>
          <span>{role}</span>
          <Link href="/account">Учётная запись</Link>
          <Link href="/">Демонстрация</Link>
        </div>
      </header>

      <div className="persistent-boundary-note">
        <strong>Рабочие данные организации</strong>
        <span>Все изменения сохраняются в PostgreSQL и доступны только участникам активной организации. Учебные предложения публичной демонстрации сюда не переносятся.</span>
      </div>

      {actionError ? <QueryError message={actionError} /> : null}
      {queryError instanceof Error ? <QueryError message={queryError.message} /> : null}
      {notice ? <p className="persistent-message persistent-message--success" role="status">{notice}</p> : null}

      <section className="persistent-metrics" aria-label="Сводка закупок">
        <article><span>Закупочные циклы</span><strong>{requests.length}</strong></article>
        <article><span>Поставщики</span><strong>{suppliers.length}</strong></article>
        <article><span>Полностью распределено позиций</span><strong>{fullyAllocatedItemCount} / {detail?.items.length ?? 0}</strong></article>
        <article><span>Распределённая сумма</span><strong>{formatKopecks(totalCommittedKopecks)}</strong></article>
      </section>

      {canImportOrders ? <OrderImportPanel key={organizationId} onImported={invalidateWorkspace} /> : null}

      <section className="persistent-panel">
        <div className="persistent-panel__heading">
          <div><p className="persistent-eyebrow">SOURCE ORDERS</p><h2>Исходные заказы организации</h2></div>
          <span>Источник снимков закупочного цикла</span>
        </div>
        {loading ? <p className="persistent-muted">Загружаем данные…</p> : sourceOrders.length === 0 ? (
          <EmptyState
            title="В организации пока нет исходных заказов"
            description="Когда заказы будут загружены из вашей учётной системы и привязаны к этой организации, здесь можно будет начать закупочный цикл. Учебная заявка №853933 сюда намеренно не копируется."
          />
        ) : (
          <div className="persistent-order-list">
            {sourceOrders.map((order) => (
              <article className="persistent-order-row" key={order.id}>
                <div><strong>Заявка №{order.number}</strong><span>{order.itemCount} поз. · {order.currency} · {formatSourceOrderDate(order.sourceOrderDate, order.createdAt)}{order.externalSource === "CSV_XLSX" ? " · Импорт CSV/XLSX" : ""}</span></div>
                {order.latestCycle && (order.latestCycle.status === "DRAFT" || order.latestCycle.status === "IN_PROGRESS") ? (
                  <span className="persistent-muted">Цикл №{order.latestCycle.cycleNumber} уже {statusLabels[order.latestCycle.status].toLowerCase()}</span>
                ) : canCreateRequests ? (
                  <div className="persistent-order-row__actions">
                    {order.latestCycle ? <span className="persistent-muted">Последний цикл №{order.latestCycle.cycleNumber}: {statusLabels[order.latestCycle.status].toLowerCase()}</span> : null}
                    <button className="persistent-button" type="button" disabled={Boolean(pendingAction)} onClick={() => void createCycle(order)}>
                      {pendingAction === "cycle" ? "Создаём…" : order.latestCycle ? "Создать следующий цикл" : "Начать закупку"}
                    </button>
                  </div>
                ) : <span className="persistent-muted">Нет права создавать закупочные циклы</span>}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="persistent-panel">
        <div className="persistent-panel__heading">
          <div><p className="persistent-eyebrow">PROCUREMENT CYCLES</p><h2>Закупочные циклы</h2></div>
          <span>Выберите цикл для работы</span>
        </div>
        {loading ? <p className="persistent-muted">Загружаем циклы…</p> : requests.length === 0 ? (
          <EmptyState title="Закупочных циклов пока нет" description="Выберите исходный заказ выше и начните первый цикл. Снимок позиций будет сформирован на сервере из данных PostgreSQL." />
        ) : (
          <div className="persistent-cycle-toolbar">
            <label htmlFor="persistent-cycle-select">Закупочный цикл</label>
            <select id="persistent-cycle-select" value={selectedRequestId} onChange={(event) => setSelectedRequestId(event.target.value)}>
              {requests.map((request) => (
                <option key={request.id} value={request.id}>Заявка №{request.order.number} · цикл {request.cycleNumber} · {statusLabels[request.status]}</option>
              ))}
            </select>
            {selectedSummary ? <span className={statusClass(selectedSummary.status)}>{statusLabels[selectedSummary.status]}</span> : null}
          </div>
        )}

        {selectedRequestId && requestDetailQuery.isLoading ? <p className="persistent-muted">Загружаем состав закупочного цикла…</p> : null}
        {detail ? (
          <>
            <div className="persistent-cycle-summary">
              <div><span>Исходная заявка</span><strong>№{detail.order.number}</strong></div>
              <div><span>Позиции</span><strong>{detail.items.length}</strong></div>
              <div><span>Полностью распределено позиций</span><strong>{fullyAllocatedItemCount} / {detail.items.length}</strong></div>
              <div><span>Закуплено на сумму</span><strong>{formatKopecks(totalCommittedKopecks)}</strong></div>
            </div>

            {detail.items.map((item) => {
              const itemAllocations = allocations.filter((allocation) => allocation.procurementRequestItemId === item.id);
              const allocated = allocationTotals.get(item.id) ?? 0;
              const remaining = Math.max(0, item.requestedQuantity - allocated);
              return (
                <article className="persistent-item" key={item.id}>
                  <div className="persistent-item__heading">
                    <span>#{item.position}</span>
                    <div><strong>{item.clientName}</strong><small>Запрошено: {item.requestedQuantity} {item.unit} · распределено: {allocated} · остаток: {remaining}</small></div>
                  </div>

                  {itemAllocations.length > 0 ? (
                    <div className="persistent-allocation-list">
                      {itemAllocations.map((allocation) => (
                        <div className="persistent-allocation" key={allocation.id}>
                          <div><strong>{allocation.supplierOffer.supplier.name}</strong><span>{allocation.offerRevision.productName} · редакция {allocation.offerRevision.revisionNumber}</span></div>
                          <div><strong>{allocation.quantity} {item.unit}</strong><span>{formatKopecks(BigInt(allocation.offerRevision.unitPriceKopecks) * BigInt(allocation.quantity))}</span></div>
                          {canAllocate && requestIsOpen ? <button className="persistent-link-button" type="button" disabled={Boolean(pendingAction)} onClick={() => void removeAllocation(allocation.id)}>Убрать</button> : null}
                        </div>
                      ))}
                    </div>
                  ) : <p className="persistent-muted">Пока нет распределений по этой позиции.</p>}

                  {item.supplierOffers.length > 0 ? (
                    <div className="persistent-offer-list">
                      {item.supplierOffers.map((offer) => {
                        const latest = offer.revisions[0];
                        const offerAllocated = itemAllocations.some((allocation) => allocation.supplierOfferId === offer.id);
                        const maxQuantity = latest?.availableQuantity == null ? remaining : Math.min(remaining, latest.availableQuantity);
                        const minQuantity = latest?.minOrderQuantity ?? 1;
                        const canAllocateQuantity = maxQuantity >= minQuantity;
                        return (
                          <div className="persistent-offer" key={offer.id}>
                            <div className="persistent-offer__body">
                              <div><strong>{offer.supplier.name}</strong><span>{latest?.productName ?? "Без редакции"}{latest?.supplierSku ? ` · ${latest.supplierSku}` : ""}</span></div>
                              {latest ? <div><strong>{formatKopecks(latest.unitPriceKopecks)}</strong><span>{latest.shippingEta} · редакция {latest.revisionNumber}</span></div> : null}
                              <span className={statusClass(offer.status)}>{offer.status === "ACTIVE" ? "Активно" : "Отозвано"}</span>
                              {latest ? <span className={statusClass(latest.compatibility)}>{latest.compatibility === "CONFIRMED" ? "Совместимость подтверждена" : "Нужна проверка"}</span> : null}
                            </div>
                            {latest ? <div className="persistent-offer__facts">
                              <span>Остаток: {latest.availableQuantity ?? "не указан"}</span>
                              <span>Минимум: {latest.minOrderQuantity ?? "не указан"}</span>
                              <span>Действует: {latest.validityDays == null ? "не указан" : `${latest.validityDays} дн.`}</span>
                            </div> : null}
                            {canAllocate && requestIsOpen && !offerAllocated && offer.status === "ACTIVE" && latest?.compatibility === "CONFIRMED" && canAllocateQuantity ? (
                              <form className="persistent-inline-form" onSubmit={(event) => void createAllocation(item, offer, event)}>
                                <label>Количество<input name="quantity" type="number" required min={minQuantity} max={maxQuantity} step="1" defaultValue={minQuantity} /></label>
                                <button className="persistent-button" type="submit" disabled={Boolean(pendingAction)}>Распределить</button>
                              </form>
                            ) : latest?.compatibility === "REVIEW_REQUIRED" ? <p className="persistent-muted">До распределения подтвердите совместимость предложения.</p> : canAllocate && requestIsOpen && !offerAllocated && offer.status === "ACTIVE" && latest && maxQuantity > 0 && !canAllocateQuantity ? <p className="persistent-muted">Доступный остаток ({maxQuantity}) меньше минимальной партии ({minQuantity}).</p> : null}
                            {canManageOffers && requestIsOpen && offer.status === "ACTIVE" ? (
                              <details className="persistent-details">
                                <summary>Добавить новую редакцию условий</summary>
                                <form className="persistent-form-grid" onSubmit={(event) => void createRevision(event, offer.id)}>
                                  <label>Наименование<input name="productName" required maxLength={300} defaultValue={latest?.productName ?? ""} /></label>
                                  <label>Артикул<input name="supplierSku" maxLength={120} defaultValue={latest?.supplierSku ?? ""} /></label>
                                  <label>Цена за единицу, ₽<input name="unitPrice" required inputMode="decimal" placeholder="1250,00" /></label>
                                  <label>Доступный остаток<input name="availableQuantity" type="number" min="0" step="1" /></label>
                                  <label>Минимальная партия<input name="minOrderQuantity" type="number" min="1" step="1" /></label>
                                  <label>Срок действия, дней<input name="validityDays" type="number" min="1" step="1" /></label>
                                  <label>Срок поставки<input name="shippingEta" required maxLength={200} defaultValue={latest?.shippingEta ?? ""} /></label>
                                  <label>Совместимость<select name="compatibility" defaultValue="REVIEW_REQUIRED"><option value="REVIEW_REQUIRED">Требует проверки</option><option value="CONFIRMED">Подтверждена</option></select></label>
                                  <label className="persistent-form-grid__wide">Комментарий<input name="recommendation" maxLength={1000} /></label>
                                  <button className="persistent-button" type="submit" disabled={Boolean(pendingAction)}>Сохранить редакцию</button>
                                </form>
                              </details>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="persistent-muted">Поставщики ещё не прислали предложения по этой позиции.</p>}

                  {canManageOffers && requestIsOpen && suppliers.length > 0 ? (
                    <details className="persistent-details">
                      <summary>Добавить предложение поставщика</summary>
                      <form className="persistent-form-grid" onSubmit={(event) => void createOffer(event, item)}>
                        <label>Поставщик<select name="supplierId" required defaultValue=""><option value="" disabled>Выберите поставщика</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
                        <label>Наименование товара<input name="productName" required maxLength={300} defaultValue={item.clientName} /></label>
                        <label>Артикул<input name="supplierSku" maxLength={120} /></label>
                        <label>Цена за единицу, ₽<input name="unitPrice" required inputMode="decimal" placeholder="1250,00" /></label>
                        <label>Доступный остаток<input name="availableQuantity" type="number" min="0" step="1" /></label>
                        <label>Минимальная партия<input name="minOrderQuantity" type="number" min="1" step="1" /></label>
                        <label>Срок действия, дней<input name="validityDays" type="number" min="1" step="1" /></label>
                        <label>Срок поставки<input name="shippingEta" required maxLength={200} placeholder="3–5 рабочих дней" /></label>
                        <label>Совместимость<select name="compatibility" defaultValue="REVIEW_REQUIRED"><option value="REVIEW_REQUIRED">Требует проверки</option><option value="CONFIRMED">Подтверждена</option></select></label>
                        <label className="persistent-form-grid__wide">Комментарий<input name="recommendation" maxLength={1000} /></label>
                        <button className="persistent-button" type="submit" disabled={Boolean(pendingAction)}>Сохранить предложение</button>
                      </form>
                    </details>
                  ) : null}
                </article>
              );
            })}

            <div className="persistent-generate">
              <div><strong>Формирование заказов поставщикам</strong><span>Генерация выполняется атомарной PostgreSQL-функцией; повторный запрос идемпотентен.</span></div>
              {canManagePurchaseOrders && requestIsOpen ? (
                <button className="persistent-button" type="button" disabled={!allFullyAllocated || Boolean(pendingAction)} onClick={() => void generatePurchaseOrders()}>
                  {pendingAction === "generate" ? "Формируем…" : "Сформировать заказы"}
                </button>
              ) : <span className="persistent-muted">Недостаточно прав или цикл закрыт</span>}
              {!allFullyAllocated && requestIsOpen ? <small>Для генерации нужно полностью распределить все позиции: {fullyAllocatedItemCount} из {detail?.items.length ?? 0}.</small> : null}
            </div>
          </>
        ) : selectedRequestId && requestDetailQuery.isError ? <QueryError message={requestDetailQuery.error instanceof Error ? requestDetailQuery.error.message : "Не удалось загрузить цикл."} /> : null}
      </section>

      <section className="persistent-lower-grid">
        <article className="persistent-panel">
          <div className="persistent-panel__heading"><div><p className="persistent-eyebrow">SUPPLIERS</p><h2>Поставщики организации</h2></div><span>{suppliers.length}</span></div>
          {suppliers.length > 0 ? <div className="persistent-supplier-list">{suppliers.map((supplier) => <div key={supplier.id}><strong>{supplier.name}</strong><span>{[supplier.inn ? `ИНН ${supplier.inn}` : "", supplier.email ?? "", supplier.phone ?? ""].filter(Boolean).join(" · ") || "Контактные данные не заполнены"}</span></div>)}</div> : <EmptyState title="Справочник поставщиков пуст" description="Добавьте реальных поставщиков вашей организации. Демонстрационные поставщики сюда не копируются." />}
          {canManageSuppliers ? (
            <details className="persistent-details" open={suppliers.length === 0}>
              <summary>Добавить поставщика</summary>
              <form className="persistent-form-grid" onSubmit={(event) => void createSupplier(event)}>
                <label>Название<input name="name" required maxLength={200} /></label>
                <label>ИНН<input name="inn" maxLength={12} /></label>
                <label>КПП<input name="kpp" maxLength={9} /></label>
                <label>Адрес<input name="address" maxLength={500} /></label>
                <label>Email<input name="email" type="email" maxLength={254} /></label>
                <label>Телефон<input name="phone" maxLength={40} /></label>
                <button className="persistent-button" type="submit" disabled={Boolean(pendingAction)}>Сохранить поставщика</button>
              </form>
            </details>
          ) : null}
        </article>

        <article className="persistent-panel">
          <div className="persistent-panel__heading"><div><p className="persistent-eyebrow">SUPPLIER PURCHASE ORDERS</p><h2>Заказы поставщикам</h2></div><span>{purchaseOrders.length}</span></div>
          {purchaseOrders.length === 0 ? <EmptyState title="Заказы ещё не сформированы" description="После полного распределения позиций заказ будет сформирован на сервере и сохранён в базе." /> : (
            <div className="persistent-po-list">
              {purchaseOrders.map((purchaseOrder) => (
                <article className="persistent-po" key={purchaseOrder.id}>
                  <div className="persistent-po__heading"><div><strong>{purchaseOrder.orderNumber}</strong><span>{purchaseOrder.supplierName}</span></div><strong>{formatKopecks(purchaseOrder.totalKopecks)}</strong></div>
                  <span className={statusClass(purchaseOrder.status)}>{purchaseOrder.status}</span>
                  <div className="persistent-po__lines">{purchaseOrder.items.map((item) => <div key={item.id}><span>#{item.position} · {item.productName}</span><strong>{item.quantity} {item.unit}</strong><span>{formatKopecks(item.lineTotalKopecks)}</span></div>)}</div>
                  <p className="persistent-muted">Поступлений: {purchaseOrder._count.receipts} · Событий: {purchaseOrder._count.events}</p>
                  {canManagePurchaseOrders && purchaseOrder.status === "DRAFT" ? <button className="persistent-button" type="button" disabled={Boolean(pendingAction)} onClick={() => void transitionPurchaseOrder(purchaseOrder.id, "ISSUED")}>Отметить отправленным поставщику</button> : null}
                  {canManagePurchaseOrders && purchaseOrder.status === "ISSUED" ? <button className="persistent-button" type="button" disabled={Boolean(pendingAction)} onClick={() => void transitionPurchaseOrder(purchaseOrder.id, "ACKNOWLEDGED")}>Подтвердить принятие поставщиком</button> : null}
                  {canManagePurchaseOrders && !purchaseOrder.supplierReference ? <form className="persistent-inline-form" onSubmit={(event) => void recordSupplierReference(event, purchaseOrder.id)}><label>Номер заказа у поставщика<input name="supplierReference" required maxLength={120} /></label><button className="persistent-button" type="submit" disabled={Boolean(pendingAction)}>Сохранить номер</button></form> : purchaseOrder.supplierReference ? <p className="persistent-muted">Номер у поставщика: {purchaseOrder.supplierReference}</p> : null}
                  <PurchaseOrderReceipts
                    organizationId={organizationId}
                    purchaseOrder={purchaseOrder}
                    canManageReceipts={canManageReceipts}
                    canViewAuditLog={canViewAuditLog}
                    onChanged={invalidateWorkspace}
                  />
                </article>
              ))}
            </div>
          )}
        </article>
      </section>
    </main>
  );
}
