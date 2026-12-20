"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Package, RefreshCw, ShieldCheck } from "lucide-react";
import { fetchOrder, summarizeOrder } from "@/entities/order";
import { useDemoScenario, ScenarioControls } from "@/features/demo-scenario";
import { AppSidebar } from "@/widgets/app-sidebar";
import { OrderDetails } from "@/widgets/order-details";
import { OrderHero } from "@/widgets/order-hero";
import { OrderItems } from "@/widgets/order-items";
import { OrderProcess } from "@/widgets/order-process";
import { PayerDetails } from "@/widgets/payer-details";
import { PaymentCard } from "@/widgets/payment-card";
import { Topbar } from "@/widgets/topbar";
import { Button, Card, SectionHeading } from "@/shared/ui";
import { formatMoney } from "@/shared/lib/format";

const ORDER_NUMBER = "853933";

function LoadingState() {
  return (
    <main className="loading-screen" role="status" aria-live="polite">
      <div className="loading-mark"><RefreshCw size={22} /></div>
      <p>Загружаем вашу заявку…</p>
    </main>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="error-screen">
      <div className="error-screen__card">
        <AlertCircle size={26} />
        <h1>Не удалось открыть заявку</h1>
        <p>{message}</p>
        <Button onClick={onRetry}><RefreshCw size={16} /> Повторить загрузку</Button>
      </div>
    </main>
  );
}

function RequestPreamble({ onRefresh, loading }: { onRefresh: () => void; loading: boolean }) {
  return (
    <div className="page-intro">
      <div>
        <p className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО / ЗАЯВКИ</p>
        <h1>Здравствуйте!</h1>
        <p>Здесь собрана вся информация по вашей заявке и предложению.</p>
      </div>
      <Button variant="secondary" onClick={onRefresh} loading={loading}>
        <RefreshCw size={15} /> Обновить
      </Button>
    </div>
  );
}

export function BuyerCabinetPage() {
  const { data: order, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["order", ORDER_NUMBER],
    queryFn: () => fetchOrder(ORDER_NUMBER)
  });
  const scenario = useDemoScenario();
  const summary = useMemo(() => order ? summarizeOrder(order) : null, [order]);

  if (isLoading) return <LoadingState />;
  if (isError || !order || !summary) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Проверьте соединение и попробуйте ещё раз."}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="app-shell" id="top">
      <AppSidebar />
      <div className="main-column">
        <Topbar payerName={order.payer.name} />
        <main className="main-content" id="application">
          <RequestPreamble onRefresh={() => void refetch()} loading={isFetching} />

          <OrderHero order={order} summary={summary} status={scenario.processingStatus} />

          <div className="workflow-grid">
            <OrderProcess status={scenario.processingStatus} onApprove={scenario.acceptOffer} />
            <PaymentCard status={scenario.paymentStatus} invoice={order.invoice} />
          </div>

          <div className="items-section">
            <SectionHeading
              eyebrow="СОСТАВ ЗАЯВКИ"
              title="Товары в заявке"
              description="Сопоставление вашего запроса с предложениями поставщиков по каждой позиции."
              action={<span className="items-counter"><Package size={15} /> {summary.matchedCount} подобрано <span>·</span> {summary.pendingCount} в работе</span>}
            />
            <Card className="items-card">
              <div className="items-card__legend">
                <span><i className="legend-dot legend-dot--green" /> Предложение найдено</span>
                <span><i className="legend-dot legend-dot--amber" /> Требуется подбор</span>
              </div>
              <OrderItems items={order.items} />
              {order.items.filter((item) => item.status === "pending").map((item) => (
                <div className="pending-explainer" key={item.id}>
                  <span className="pending-explainer__icon"><AlertCircle size={18} /></span>
                  <div>
                    <strong>Позиция {item.id} пока без предложения</strong>
                    <p>Мы ищем подходящий товар у поставщиков. Цена, сумма и срок отгрузки появятся после подтверждения наличия. Эта позиция <b>не включена</b> в текущий итог.</p>
                  </div>
                </div>
              ))}
              <div className="items-total">
                <div className="items-total__caption">
                  <span>Итого по подобранным позициям</span>
                  <small>{summary.matchedCount} из {order.totalCount} позиций</small>
                </div>
                <div className="items-total__amount">{formatMoney(summary.totalKopecks)}</div>
              </div>
              <div className="total-warning">
                <AlertCircle size={15} />
                <span>Предварительная сумма: итог изменится, когда будет подобрана и оценена оставшаяся позиция.</span>
              </div>
            </Card>
          </div>

          <div className="details-grid">
            <PayerDetails payer={order.payer} />
            <OrderDetails
              order={order}
              summary={summary}
              processingStatus={scenario.processingStatus}
              paymentStatus={scenario.paymentStatus}
            />
          </div>

          <ScenarioControls
            processingStatus={scenario.processingStatus}
            paymentStatus={scenario.paymentStatus}
            onProcessingChange={scenario.setProcessingStatus}
            onPaymentChange={scenario.setPaymentStatus}
          />

          <footer className="page-footer">
            <span>© Кабинет покупателя · Демонстрационный прототип</span>
            <span><ShieldCheck size={13} /> Данные и документы учебные</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
