"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  ArrowDownUp,
  ClipboardCheck,
  BadgeCheck,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Search,
  Clock3,
  FileDown,
  FilePlus2,
  PackageCheck,
  Plus,
  RotateCcw,
  ShoppingCart,
  Sparkles,
  Truck,
  X
} from "lucide-react";
import type { Order } from "@/entities/order";
import {
  addOfferAllocation,
  buildDemoSupplierOffers,
  createTrainingAlternativesForItem,
  calculateProcurementSummary,
  createSupplierPurchaseOrderDrafts,
  buildSupplierPurchaseOrderCsv,
  buildSupplierPurchaseOrderFilename,
  getAllocatedQuantity,
  getRemainingQuantity,
  removeOfferAllocation,
  requestAlternative,
  ProcurementRuleError,
  type ProcurementAllocations,
  type ProcurementItem,
  type SupplierOffer,
  type SupplierPurchaseOrderDraft
} from "@/entities/procurement";
import { formatMoney, formatQuantity, formatUnitPrice } from "@/shared/lib/format";
import { Badge, Button, Card } from "@/shared/ui";

function OfferCard({
  offer,
  item,
  remainingQuantity,
  allocatedQuantity,
  inputQuantity,
  onQuantityChange,
  onAdd,
  onRemove,
  offerNumber
}: {
  offer: SupplierOffer;
  item: ProcurementItem;
  remainingQuantity: number;
  allocatedQuantity: number;
  inputQuantity: number;
  onQuantityChange: (value: string) => void;
  onAdd: () => void;
  onRemove: () => void;
  offerNumber: number;
}) {
  const maxQuantity = offer.availableQuantity === null
    ? remainingQuantity
    : Math.min(offer.availableQuantity, remainingQuantity);
  const isAllocated = allocatedQuantity > 0;
  const extendedTotal = offer.unitPriceKopecks * (isAllocated ? allocatedQuantity : Math.max(0, inputQuantity));

  return (
    <article className={`procurement-offer ${offer.origin === "request_data" ? "procurement-offer--source" : "procurement-offer--alternative"}`}>
      <div className="procurement-offer__top">
        <div className="procurement-offer__supplier">
          <span className="procurement-offer__supplier-icon"><Building2 size={15} /></span>
          <div>
            <strong>{offer.supplierName}</strong>
            <small>{offer.origin === "request_data" ? "Текущий вариант из исходной заявки" : "Коммерческое предложение · учебные данные"}</small>
          </div>
        </div>
        {offer.origin === "request_data"
          ? <Badge tone="blue">Текущий вариант</Badge>
          : <Badge tone="neutral">Предложение поставщика №{offerNumber}</Badge>}
      </div>

      <div className="procurement-offer__product">
        <strong>{offer.productName}</strong>
        {offer.supplierSku ? <span>Артикул: {offer.supplierSku}</span> : null}
      </div>

      <div className="procurement-offer__price-row">
        <div>
          <span>Цена за единицу</span>
          <strong>{formatUnitPrice(offer.unitPriceKopecks)}</strong>
        </div>
        <div>
          <span>{isAllocated ? `В закупке · ${formatQuantity(allocatedQuantity, item.unit)}` : `Сумма за ${formatQuantity(Math.max(0, inputQuantity), item.unit)}`}</span>
          <strong>{formatMoney(extendedTotal)}</strong>
        </div>
      </div>

      <div className="procurement-offer__facts">
        <div><Boxes size={14} /><span>Доступно: <b>{offer.availableQuantity === null ? "остаток не указан" : formatQuantity(offer.availableQuantity, item.unit)}</b></span></div>
        <div><Truck size={14} /><span>{offer.shippingEta}</span></div>
        <div><Clock3 size={14} /><span>{offer.validityDays === null ? "Срок действия предложения не указан" : `Цена действует ещё ${offer.validityDays} дн.`}</span></div>
        <div><PackageCheck size={14} /><span>Минимальная партия: {offer.minOrderQuantity === null ? "не указана" : formatQuantity(offer.minOrderQuantity, item.unit)}</span></div>
      </div>

      <div className={`procurement-offer__compatibility ${offer.compatibility === "confirmed" ? "is-confirmed" : "is-review"}`}>
        {offer.compatibility === "confirmed" ? <BadgeCheck size={14} /> : <AlertCircle size={14} />}
        <span>{offer.compatibility === "confirmed" ? "Сопоставлено в исходной заявке" : "Технические характеристики требуют проверки"}</span>
      </div>
      <p className="procurement-offer__recommendation">{offer.recommendation}</p>

      {isAllocated ? (
        <div className="procurement-offer__allocated">
          <span><Check size={14} /> В закупку включено: <b>{formatQuantity(allocatedQuantity, item.unit)}</b></span>
          <Button variant="ghost" onClick={onRemove}><X size={14} /> Убрать</Button>
        </div>
      ) : (
        <div className="procurement-offer__actions">
          <label>
            <span>Количество</span>
            <input
              aria-label={offer.origin === "request_data" ? `Количество у исходного предложения позиции ${item.id}` : `Количество у ${offer.supplierName} для позиции ${item.id}`}
              type="number"
              min={offer.minOrderQuantity ?? 1}
              max={maxQuantity}
              step="1"
              value={inputQuantity}
              disabled={remainingQuantity === 0}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onQuantityChange(event.target.value)}
            />
          </label>
          <Button onClick={onAdd} disabled={remainingQuantity === 0 || maxQuantity < (offer.minOrderQuantity ?? 1) || inputQuantity < (offer.minOrderQuantity ?? 1) || inputQuantity > maxQuantity}>
            <Plus size={15} /> Добавить
          </Button>
        </div>
      )}
    </article>
  );
}


function downloadSupplierDraft(draft: SupplierPurchaseOrderDraft) {
  const blob = new Blob([buildSupplierPurchaseOrderCsv(draft)], {
    type: "text/csv;charset=utf-8;"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = buildSupplierPurchaseOrderFilename(draft);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PurchaseOrderDrafts({
  drafts,
  onBackToSelection
}: {
  drafts: SupplierPurchaseOrderDraft[];
  onBackToSelection: () => void;
}) {
  if (drafts.length === 0) return null;
  const totalKopecks = drafts.reduce((total, draft) => total + draft.totalKopecks, 0);
  const totalLines = drafts.reduce((total, draft) => total + draft.lines.length, 0);

  return (
    <div className="procurement-drafts" aria-live="polite">
      <div className="procurement-drafts__success">
        <span className="procurement-drafts__success-icon"><Check size={18} /></span>
        <div>
          <strong>Черновики сформированы</strong>
          <p>Распределение подготовлено. Проверьте состав каждого заказа перед следующим этапом.</p>
        </div>
        <Badge tone="green">Готово к проверке</Badge>
      </div>
      <div className="procurement-drafts__heading">
        <div>
          <p className="eyebrow">ЗАКАЗЫ ПО ПОСТАВЩИКАМ</p>
          <h3>Результат формирования</h3>
        </div>
        <Badge tone="blue">{drafts.length} {drafts.length === 1 ? "заказ" : drafts.length < 5 ? "заказа" : "заказов"}</Badge>
      </div>
      <div className="procurement-drafts__summary">
        <div><span>Черновиков заказов</span><strong>{drafts.length}</strong></div>
        <div><span>Строк заказа</span><strong>{totalLines}</strong></div>
        <div><span>Общая сумма</span><strong>{formatMoney(totalKopecks)}</strong></div>
      </div>
      <p className="procurement-drafts__note">Это учебные черновики: они не отправляются поставщикам и не сохраняются в базе данных.</p>
      <div className="procurement-drafts__list">
        {drafts.map((draft) => (
          <article className="procurement-draft" key={draft.id}>
            <div className="procurement-draft__top">
              <div><span>{draft.number}</span><strong>{draft.supplierName}</strong></div>
              <strong className="procurement-draft__total">{formatMoney(draft.totalKopecks)}</strong>
            </div>
            <div className="procurement-draft__lines">
              {draft.lines.map((line) => (
                <div className="procurement-draft__line" key={`${draft.id}-${line.orderItemId}-${line.supplierSku ?? line.supplierProductName}`}>
                  <span><b>#{line.position}</b> {line.supplierProductName}</span>
                  <strong>{formatQuantity(line.quantity, line.unit)}</strong>
                  <strong>{formatMoney(line.lineTotalKopecks)}</strong>
                </div>
              ))}
            </div>
            <div className="procurement-draft__footer">
              <span>{draft.lines.length} поз. · {Object.entries(draft.quantityByUnit).map(([unit, quantity]) => formatQuantity(quantity, unit)).join(" · ")}</span>
              <span>Сроки: {draft.lines.map((line) => line.shippingEta).filter((value, index, array) => array.indexOf(value) === index).join("; ")}</span>
            </div>
            <div className="procurement-draft__actions">
              <span>Экспортируется состав именно этого черновика.</span>
              <Button
                variant="secondary"
                onClick={() => downloadSupplierDraft(draft)}
                aria-label={`Скачать спецификацию CSV для заказа ${draft.number}`}
              >
                <FileDown size={15} /> Скачать спецификацию CSV
              </Button>
            </div>
          </article>
        ))}
      </div>
      <div className="procurement-drafts__actions">
        <Button variant="secondary" onClick={onBackToSelection}><ArrowDownUp size={14} /> Вернуться к распределению</Button>
        <span>Перед отправкой нужно подтвердить поставщика, состав и условия каждого заказа.</span>
      </div>
    </div>
  );
}

export function ProcurementWorkspace({ order }: { order: Order }) {
  const [expandedItemId, setExpandedItemId] = useState<number | null>(1);
  const [managerMode, setManagerMode] = useState(false);
  const [additionalOffers, setAdditionalOffers] = useState<SupplierOffer[]>([]);
  const [allocations, setAllocations] = useState<ProcurementAllocations>({});
  const [requestedAlternativeIds, setRequestedAlternativeIds] = useState<number[]>([]);
  const [quantityInputs, setQuantityInputs] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<SupplierPurchaseOrderDraft[] | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const draftResultRef = useRef<HTMLDivElement | null>(null);
  const basketRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (drafts) {
      draftResultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      draftResultRef.current?.focus({ preventScroll: true });
    }
  }, [drafts]);

  const procurementItems = order.items as ProcurementItem[];
  const offers = useMemo(() => [...buildDemoSupplierOffers(procurementItems), ...additionalOffers], [procurementItems, additionalOffers]);
  const activeItems = useMemo(() => procurementItems.map((item) => (
    item.status === "pending" && offers.some((offer) => offer.orderItemId === item.id)
      ? { ...item, status: "matched" as const }
      : item
  )), [procurementItems, offers]);
  const summary = useMemo(
    () => calculateProcurementSummary(activeItems, offers, allocations),
    [activeItems, offers, allocations]
  );
  const groupedOffers = useMemo(() => {
    const result = new Map<number, SupplierOffer[]>();
    for (const offer of offers) {
      result.set(offer.orderItemId, [...(result.get(offer.orderItemId) ?? []), offer]);
    }
    return result;
  }, [offers]);

  const handleAddAllocation = (item: ProcurementItem, offer: SupplierOffer, quantity: number) => {
    try {
      const next = addOfferAllocation(item, offer, quantity, allocations);
      setAllocations(next);
      setDrafts(null);
      setFeedback({ tone: "success", message: `Добавлено ${formatQuantity(quantity, item.unit)} · ${offer.supplierName}.` });
    } catch (error) {
      setFeedback({
        tone: "error",
        message: error instanceof ProcurementRuleError ? error.message : "Не удалось добавить предложение."
      });
    }
  };

  const handleCreateDrafts = () => {
    try {
      const nextDrafts = createSupplierPurchaseOrderDrafts(activeItems, offers, allocations);
      if (nextDrafts.length === 0) {
        setFeedback({ tone: "error", message: "Сначала распределите хотя бы одну товарную позицию между поставщиками." });
        return;
      }
      setDrafts(nextDrafts);
      setFeedback({ tone: "success", message: `Готово: сформировано черновиков заказов — ${nextDrafts.length}. Переходим к результату.` });
    } catch (error) {
      setFeedback({
        tone: "error",
        message: error instanceof Error ? error.message : "Не удалось сформировать черновики заказов."
      });
    }
  };

  const handleReset = () => {
    setAllocations({});
    setRequestedAlternativeIds([]);
    setAdditionalOffers([]);
    setManagerMode(false);
    setQuantityInputs({});
    setDrafts(null);
    setFeedback({ tone: "success", message: "Демонстрационный состав закупки сброшен." });
  };

  const totalOfferCount = offers.length;
  const allocatedOfferCount = Object.values(allocations).reduce((total, itemAllocations) => total + itemAllocations.length, 0);

  return (
    <section className="procurement-section" id="procurement" aria-labelledby="procurement-title">
      <div className="section-heading procurement-section__heading">
        <div>
          <p className="eyebrow">PROCUREMENT WORKSPACE</p>
          <h2 id="procurement-title">Управление закупкой</h2>
          <p className="section-heading__description">Сравните предложения, распределите количество между поставщиками и сформируйте черновики заказов.</p>
        </div>
        <div className="procurement-section__heading-actions">
          <Badge tone="amber"><Sparkles size={12} /> Учебный сценарий</Badge>
          <Button variant={managerMode ? "primary" : "secondary"} onClick={() => setManagerMode((current) => !current)}><ClipboardCheck size={14} /> {managerMode ? "Менеджер · демо: включён" : "Режим менеджера · демо"}</Button>
          <Button variant="ghost" onClick={handleReset} disabled={allocatedOfferCount === 0 && requestedAlternativeIds.length === 0 && additionalOffers.length === 0 && drafts === null && !managerMode}>
            <RotateCcw size={14} /> Сбросить выбор
          </Button>
        </div>
      </div>

      <div className="procurement-demo-notice">
        <CircleHelp size={17} />
        <p><b>Учебная модель закупки.</b> Дополнительные поставщики, товары, цены, остатки и сроки созданы для демонстрации сравнения и не являются реальными коммерческими предложениями. Все решения хранятся только на странице и сбрасываются после перезагрузки.</p>
      </div>

      <div className="procurement-metrics">
        <Card className="procurement-metric">
          <span>Предложений в подборе</span>
          <strong>{totalOfferCount}</strong>
          <small>по {summary.matchedItemCount} подобранным позициям</small>
        </Card>
        <Card className="procurement-metric">
          <span>Позиций в закупке</span>
          <strong>{summary.selectedItemCount} <small>/ {summary.matchedItemCount}</small></strong>
          <small>{summary.fullyAllocatedItemCount} полностью распределено · {summary.partiallyAllocatedItemCount} частично</small>
        </Card>
        <Card className="procurement-metric procurement-metric--total">
          <span>Стоимость выбранного состава</span>
          <strong>{formatMoney(summary.totalKopecks)}</strong>
          <small>{formatQuantity(summary.allocatedQuantity, "шт.")} распределено по поставщикам</small>
        </Card>
      </div>

      <div className="procurement-layout">
        <div className="procurement-items">
          <div className="procurement-panel-heading">
            <div><p className="eyebrow">ПОЗИЦИИ ЗАЯВКИ</p><h3>Подбор и распределение</h3></div>
            <span>{summary.remainingMatchedQuantity} шт. не распределено</span>
          </div>

          {procurementItems.map((item) => {
            const itemOffers = groupedOffers.get(item.id) ?? [];
            const hasSourcedOffer = itemOffers.length > 0;
            const waitingForSourcing = item.status === "pending" && !hasSourcedOffer;
            const allocationItem: ProcurementItem = waitingForSourcing ? item : { ...item, status: "matched" };
            const canAddManagerOffers = managerMode && itemOffers.length < (item.status === "pending" ? 2 : 3);
            const isExpanded = expandedItemId === item.id;
            const itemAllocations = allocations[item.id] ?? [];
            const allocatedQuantity = getAllocatedQuantity(item.id, allocations);
            const remainingQuantity = getRemainingQuantity(item, allocations);
            const isAlternativeRequested = requestedAlternativeIds.includes(item.id);

            return (
              <article className={`procurement-item ${waitingForSourcing ? "procurement-item--pending" : ""}`} key={item.id}>
                <div className="procurement-item__row">
                  <span className="procurement-item__number">{String(item.id).padStart(2, "0")}</span>
                  <div className="procurement-item__copy">
                    <strong>{item.clientName}</strong>
                    <span>{formatQuantity(item.quantity, item.unit)} · {hasSourcedOffer ? `${itemOffers.length} предлож.` : "Ожидает подбора"}</span>
                  </div>
                  <div className="procurement-item__status">
                    {waitingForSourcing ? <Badge tone="amber">Нет предложения</Badge> : allocatedQuantity === item.quantity ? <Badge tone="green"><Check size={12} /> Распределено</Badge> : allocatedQuantity > 0 ? <Badge tone="blue">Частично</Badge> : <Badge tone="neutral">Не выбрано</Badge>}
                    {!waitingForSourcing ? <span>{formatQuantity(remainingQuantity, item.unit)} осталось</span> : null}
                  </div>
                  <Button
                    variant="secondary"
                    className="procurement-item__toggle"
                    onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                    aria-expanded={isExpanded}
                    aria-controls={`procurement-offers-${item.id}`}
                    aria-label={waitingForSourcing
                      ? `Открыть подбор позиции ${item.id}`
                      : isExpanded
                        ? `Скрыть сравнение по позиции ${item.id}`
                        : `Сравнить ${itemOffers.length} предложения по позиции ${item.id}`}
                  >
                    {waitingForSourcing
                      ? "Открыть подбор"
                      : isExpanded
                        ? "Скрыть сравнение"
                        : `Сравнить ${itemOffers.length} предложения`}
                    {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </Button>
                </div>

                {isAlternativeRequested ? <div className="procurement-item__request-state"><Check size={13} /> Запрос на дополнительный подбор отмечен в демонстрации.</div> : null}

                {isExpanded ? (
                  <div className="procurement-item__offers" id={`procurement-offers-${item.id}`}>
                    {waitingForSourcing ? (
                      <div className="procurement-pending-state">
                        <div><AlertCircle size={18} /><div><strong>Предложения пока нет</strong><p>Позиция не включается в стоимость. В реальной системе запрос уйдёт менеджеру по подбору.</p></div></div>
                        <div className="procurement-pending-state__actions">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setRequestedAlternativeIds((current) => requestAlternative(item.id, current));
                              setFeedback({ tone: "success", message: `Запрос на подбор позиции ${item.id} отмечен в демонстрации.` });
                            }}
                            disabled={isAlternativeRequested}
                          >
                            <Search size={15} /> {isAlternativeRequested ? "Запрос отмечен" : "Запросить подбор"}
                          </Button>
                          {managerMode ? <Button onClick={() => {
                            setAdditionalOffers((current) => [...current.filter((offer) => offer.orderItemId !== item.id), ...createTrainingAlternativesForItem(item)]);
                            setRequestedAlternativeIds((current) => current.filter((id) => id !== item.id));
                            setDrafts(null);
                            setExpandedItemId(item.id);
                            setFeedback({ tone: "success", message: "Добавлены два предложения поставщиков. Переключитесь в режим покупателя для сравнения." });
                          }}><Plus size={14} /> Добавить предложения поставщиков</Button> : null}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="procurement-comparison-context">
                          <div>
                            <p className="eyebrow">СРАВНЕНИЕ ПРЕДЛОЖЕНИЙ · ПОЗИЦИЯ №{item.id}</p>
                            <strong>{item.clientName}</strong>
                            <span>Запрос покупателя: {formatQuantity(item.quantity, item.unit)} · доступно вариантов: {itemOffers.length}</span>
                          </div>
                          <div className="procurement-comparison-context__criteria">
                            <span>Сравнивайте по:</span>
                            <b>цене</b><b>остатку</b><b>сроку</b><b>минимальной партии</b><b>соответствию</b>
                          </div>
                        </div>
                        {canAddManagerOffers ? <div className="procurement-manager-action"><div><strong>Работа менеджера закупок</strong><span>Добавьте ещё два предложения поставщиков, чтобы покупатель мог сравнить условия.</span></div><Button variant="secondary" onClick={() => {
                          const newOffers = createTrainingAlternativesForItem(allocationItem).filter((offer) => !itemOffers.some((existing) => existing.id === offer.id));
                          setAdditionalOffers((current) => [...current.filter((offer) => offer.orderItemId !== item.id), ...newOffers]);
                          setRequestedAlternativeIds((current) => current.filter((id) => id !== item.id));
                          setDrafts(null);
                          setFeedback({ tone: "success", message: `Добавлено альтернативных предложений: ${newOffers.length}.` });
                        }} disabled={itemOffers.some((offer) => offer.origin === "training_alternative")}>
                          <Plus size={14} /> Добавить альтернативы
                        </Button></div> : null}
                        <div className="procurement-item__offers-heading">
                          <div><strong>Предложения поставщиков</strong><span>Требуется распределить {formatQuantity(item.quantity, item.unit)}. Можно разделить объём между несколькими поставщиками.</span></div>
                          <Badge tone={remainingQuantity === 0 ? "green" : "blue"}>{remainingQuantity === 0 ? "Количество распределено" : `Осталось ${formatQuantity(remainingQuantity, item.unit)}`}</Badge>
                        </div>
                        <div className="procurement-offers-grid">
                          {itemOffers.map((offer, offerIndex) => {
                            const allocation = itemAllocations.find((value) => value.offerId === offer.id);
                            const supplierOfferNumber = itemOffers
                              .slice(0, offerIndex + 1)
                              .filter((candidate) => candidate.origin !== "request_data").length;
                            const defaultQuantity = offer.availableQuantity === null
                              ? remainingQuantity
                              : Math.min(remainingQuantity, offer.availableQuantity);
                            const rawQuantity = quantityInputs[offer.id];
                            const inputQuantity = rawQuantity === undefined ? defaultQuantity : Number(rawQuantity);

                            return (
                              <OfferCard
                                key={offer.id}
                                offer={offer}
                                offerNumber={supplierOfferNumber}
                                item={allocationItem}
                                remainingQuantity={remainingQuantity}
                                allocatedQuantity={allocation?.quantity ?? 0}
                                inputQuantity={Number.isFinite(inputQuantity) ? inputQuantity : 0}
                                onQuantityChange={(value) => setQuantityInputs((current) => ({ ...current, [offer.id]: value }))}
                                onAdd={() => handleAddAllocation(allocationItem, offer, inputQuantity)}
                                onRemove={() => {
                                  setAllocations((current) => removeOfferAllocation(item.id, offer.id, current));
                                  setDrafts(null);
                                  setFeedback({ tone: "success", message: "Распределение удалено из закупки." });
                                }}
                              />
                            );
                          })}
                        </div>
                        {itemAllocations.length > 0 ? (
                          <div className="procurement-item__allocation-summary">
                            <PackageCheck size={15} />
                            Распределено {formatQuantity(allocatedQuantity, item.unit)} из {formatQuantity(item.quantity, item.unit)}.
                            {remainingQuantity > 0 ? ` Остаток ${formatQuantity(remainingQuantity, item.unit)} можно добавить у другого поставщика.` : " Потребность по позиции закрыта."}
                          </div>
                        ) : null}
                        <div className="procurement-item__request-alternative">
                          <span>Не подходит ни один вариант?</span>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setRequestedAlternativeIds((current) => requestAlternative(item.id, current));
                              setFeedback({ tone: "success", message: `Запрос дополнительных вариантов по позиции ${item.id} отмечен в демонстрации.` });
                            }}
                            disabled={isAlternativeRequested}
                          >
                            <ArrowDownUp size={14} /> {isAlternativeRequested ? "Альтернативы запрошены" : "Запросить другие варианты"}
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <aside className="procurement-basket" aria-label="Состав закупки" ref={basketRef}>
          <div className="procurement-basket__heading">
            <span><ShoppingCart size={17} /></span>
            <div><h3>Состав закупки</h3><p>Выбранные предложения</p></div>
          </div>
          {allocatedOfferCount === 0 ? (
            <div className="procurement-basket__empty"><PackageCheck size={25} /><strong>Пока ничего не выбрано</strong><p>Добавьте предложения из списка слева. Количество можно распределить между несколькими поставщиками.</p></div>
          ) : (
            <div className="procurement-basket__lines">
              {procurementItems.flatMap((item) => (allocations[item.id] ?? []).map((allocation) => {
                const offer = offers.find((candidate) => candidate.id === allocation.offerId);
                if (!offer) return null;
                return (
                  <div className="procurement-basket__line" key={`${item.id}-${offer.id}`}>
                    <div><strong>#{item.id} · {item.clientName}</strong><span>{offer.supplierName}</span></div>
                    <div><span>{formatQuantity(allocation.quantity, item.unit)} × {formatUnitPrice(offer.unitPriceKopecks)}</span><strong>{formatMoney(allocation.quantity * offer.unitPriceKopecks)}</strong></div>
                  </div>
                );
              }))}
            </div>
          )}
          <div className="procurement-basket__totals">
            <div><span>Позиций с выбором</span><strong>{summary.selectedItemCount}</strong></div>
            <div><span>Распределено</span><strong>{formatQuantity(summary.allocatedQuantity, "шт.")}</strong></div>
            <div className="is-total"><span>Стоимость состава</span><strong>{formatMoney(summary.totalKopecks)}</strong></div>
          </div>
          {summary.remainingMatchedQuantity > 0 || summary.pendingItemCount > 0 ? (
            <div className="procurement-basket__warning"><AlertCircle size={14} /> Не всё количество распределено. Черновики можно сформировать для уже выбранной части; оставшееся количество не попадёт в заказы.</div>
          ) : null}
          <Button
            className="procurement-basket__create"
            onClick={() => {
              if (drafts) {
                draftResultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                draftResultRef.current?.focus({ preventScroll: true });
                return;
              }
              handleCreateDrafts();
            }}
            disabled={allocatedOfferCount === 0}
          >
            {drafts ? <Check size={16} /> : <FilePlus2 size={16} />}
            {drafts ? "Перейти к сформированным черновикам" : "Сформировать черновики заказов"}
          </Button>
          <p className="procurement-basket__disclaimer">Черновики группируются по поставщикам и не отправляются автоматически.</p>
        </aside>
      </div>

      {feedback ? (
        <div className={`procurement-feedback procurement-feedback--${feedback.tone}`} role="status" aria-live="polite">
          {feedback.tone === "success" ? <Check size={15} /> : <AlertCircle size={15} />}
          <span>{feedback.message}</span>
          <button type="button" aria-label="Закрыть уведомление" onClick={() => setFeedback(null)}><X size={14} /></button>
        </div>
      ) : null}

      {drafts ? (
        <div className="procurement-draft-result" id="procurement-draft-result" ref={draftResultRef} tabIndex={-1} aria-label="Результат формирования заказов">
          <PurchaseOrderDrafts
            drafts={drafts}
            onBackToSelection={() => {
              basketRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          />
        </div>
      ) : null}
    </section>
  );
}
