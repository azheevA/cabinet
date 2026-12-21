"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { fetchOrder, summarizeOrder } from "@/entities/order";
import { useDemoScenario, ScenarioControls } from "@/features/demo-scenario";
import { AppSidebar } from "@/widgets/app-sidebar";
import { OrderDetails } from "@/widgets/order-details";
import { OrderHero } from "@/widgets/order-hero";
import { OrderProcess } from "@/widgets/order-process";
import { PayerDetails } from "@/widgets/payer-details";
import { PaymentCard } from "@/widgets/payment-card";
import { ProcurementWorkspace } from "@/widgets/procurement-workspace";
import { Topbar } from "@/widgets/topbar";
import { Button } from "@/shared/ui";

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

          <ProcurementWorkspace order={order} />

          <div className="workflow-grid">
            <OrderProcess status={scenario.processingStatus} onApprove={scenario.acceptOffer} />
            <PaymentCard status={scenario.paymentStatus} invoice={order.invoice} />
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

          <details className="demo-tools-disclosure">
            <summary>Инструменты демонстрации статусов</summary>
            <p>Служебные переключатели для показа разных состояний заявки. Они не относятся к рабочим действиям покупателя и не сохраняют изменения.</p>
            <ScenarioControls
              processingStatus={scenario.processingStatus}
              paymentStatus={scenario.paymentStatus}
              onProcessingChange={scenario.setProcessingStatus}
              onPaymentChange={scenario.setPaymentStatus}
            />
          </details>

          <footer className="page-footer">
            <span>© Кабинет покупателя · Демонстрационный прототип</span>
            <span><ShieldCheck size={13} /> Данные и документы учебные</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
