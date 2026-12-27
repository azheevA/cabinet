import { Badge } from "@/shared/ui";
import { AuthNavigation } from "@/features/auth/ui/auth-navigation";

export function Topbar({ payerName }: { payerName: string }) {
  return (
    <header className="topbar">
      <div className="topbar__crumbs"><span>Кабинет</span><span className="crumb-separator">/</span><strong>Мои заявки</strong></div>
      <div className="topbar__right">
        <Badge tone="amber">Демонстрационные данные</Badge>
        <AuthNavigation />
        <span className="topbar__divider" />
        <span className="topbar__avatar" aria-hidden="true">УП</span>
        <span className="topbar__payer" title={payerName}>{payerName}</span>
      </div>
    </header>
  );
}
