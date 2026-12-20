import { ArrowRight, CircleHelp, FileText, LayoutDashboard, Package, ShieldCheck, UserRound } from "lucide-react";

export function AppSidebar() {
  return (
    <aside className="sidebar">
      <a className="brand" href="#top" aria-label="Снабжение — главная">
        <span className="brand__mark"><Package size={20} strokeWidth={2.2} /></span>
        <span className="brand__text">снабжение<span>ЛИЧНЫЙ КАБИНЕТ</span></span>
      </a>
      <div className="sidebar__section-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <nav className="sidebar-nav" aria-label="Основная навигация">
        <a className="sidebar-nav__link sidebar-nav__link--active" href="#application" aria-current="page">
          <LayoutDashboard size={18} /> Мои заявки <span className="sidebar-nav__count">1</span>
        </a>
        <a className="sidebar-nav__link" href="#documents"><FileText size={18} /> Документы</a>
        <a className="sidebar-nav__link" href="#payer"><UserRound size={18} /> Реквизиты</a>
      </nav>
      <div className="sidebar__bottom">
        <div className="help-card">
          <span className="help-card__icon"><CircleHelp size={17} /></span>
          <strong>Нужна помощь?</strong>
          <p>Вопросы по заявке можно обсудить с менеджером.</p>
          <span className="help-card__link">Поддержка <ArrowRight size={13} /></span>
        </div>
        <div className="sidebar__footnote"><ShieldCheck size={14} /> Защищённый кабинет</div>
      </div>
    </aside>
  );
}
