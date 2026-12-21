import { Boxes, CircleHelp, FileText, LayoutDashboard, Package, ShieldCheck, UserRound } from "lucide-react";

export function AppSidebar() {
  return (
    <>
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="Снабжение — главная">
          <span className="brand__mark"><Package size={20} strokeWidth={2.2} /></span>
          <span className="brand__text">снабжение<span>ЛИЧНЫЙ КАБИНЕТ</span></span>
        </a>
        <div className="sidebar__section-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="sidebar-nav" aria-label="Основная навигация">
          <a className="sidebar-nav__link sidebar-nav__link--active" href="#application" aria-current="page" title="Мои заявки">
            <LayoutDashboard size={18} /> <span>Мои заявки</span><span className="sidebar-nav__count">1</span>
          </a>
          <a className="sidebar-nav__link" href="#procurement" title="Управление закупкой"><Boxes size={18} /><span>Закупка</span></a>
          <a className="sidebar-nav__link" href="#documents" title="Документы"><FileText size={18} /><span>Документы</span></a>
          <a className="sidebar-nav__link" href="#payer" title="Реквизиты"><UserRound size={18} /><span>Реквизиты</span></a>
        </nav>
        <div className="sidebar__bottom">
          <div className="help-card">
            <span className="help-card__icon"><CircleHelp size={17} /></span>
            <strong>Нужна помощь?</strong>
            <p>Вопросы по заявке можно обсудить с менеджером.</p>
            <p className="help-card__hint">Обратитесь к менеджеру вашей компании</p>
          </div>
          <div className="sidebar__footnote"><ShieldCheck size={14} /> Защищённый кабинет</div>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Навигация по кабинету">
        <a className="mobile-nav__link" href="#application" aria-current="page">
          <LayoutDashboard size={19} /><span>Заявка</span>
        </a>
        <a className="mobile-nav__link" href="#procurement">
          <Boxes size={19} /><span>Закупка</span>
        </a>
        <a className="mobile-nav__link" href="#documents">
          <FileText size={19} /><span>Документы</span>
        </a>
        <a className="mobile-nav__link" href="#payer">
          <UserRound size={19} /><span>Реквизиты</span>
        </a>
      </nav>
    </>
  );
}
