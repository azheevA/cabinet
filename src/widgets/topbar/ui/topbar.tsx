import { ChevronDown } from "lucide-react";
import { Badge } from "@/shared/ui";

export function Topbar({ payerName }: { payerName: string }) {
  return (
    <header className="topbar">
      <div className="topbar__crumbs"><span>Кабинет</span><span className="crumb-separator">/</span><strong>Мои заявки</strong></div>
      <div className="topbar__right">
        <Badge tone="amber">Демонстрационные данные</Badge>
        <span className="topbar__divider" />
        <span className="topbar__avatar">УП</span>
        <span className="topbar__payer">{payerName}</span>
        <ChevronDown size={15} className="topbar__chevron" />
      </div>
    </header>
  );
}
