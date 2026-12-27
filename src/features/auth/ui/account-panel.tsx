"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Role = "OWNER" | "ADMIN" | "PROCUREMENT_MANAGER" | "BUYER" | "VIEWER";
type MembershipStatus = "ACTIVE" | "SUSPENDED";
type Membership = {
  id: string;
  user: { id: string; email: string; name: string; status: "ACTIVE" | "DISABLED" };
  role: Role;
  status: MembershipStatus;
  createdAt: string;
};
type Invitation = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};
type AuditEvent = {
  id: string;
  eventType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  actorUser: { id: string; name: string; email: string } | null;
};
type Session = {
  id: string;
  activeOrganizationId: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
};
type AccountSnapshot = {
  user: { id: string; email: string; name: string };
  memberships: Array<{ id: string; organizationId: string; organizationName: string; role: Role }>;
  activeOrganizationId: string | null;
  activeRole: Role | null;
  capabilities: string[];
};

const roles: Role[] = ["OWNER", "ADMIN", "PROCUREMENT_MANAGER", "BUYER", "VIEWER"];
const roleLabels: Record<Role, string> = {
  OWNER: "Владелец",
  ADMIN: "Администратор",
  PROCUREMENT_MANAGER: "Менеджер закупок",
  BUYER: "Закупщик",
  VIEWER: "Наблюдатель",
};

async function apiRequest<T>(url: string, method = "GET", payload?: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const result = await response.json().catch(() => ({})) as T & { message?: string };
  if (!response.ok) throw new Error(result.message ?? "Не удалось выполнить запрос");
  return result;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("ru-RU");
}

export function AccountPanel({ initial }: { initial: AccountSnapshot }) {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("VIEWER");
  const [invitationUrl, setInvitationUrl] = useState<string | null>(null);
  const [passwordResetUrl, setPasswordResetUrl] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const canManageMembers = initial.capabilities.includes("manage_members");
  const canViewAudit = initial.capabilities.includes("view_audit_log");
  const allowedInviteRoles = useMemo(
    () => initial.activeRole === "OWNER" ? roles : roles.filter((role) => !["OWNER", "ADMIN"].includes(role)),
    [initial.activeRole],
  );

  const loadData = useCallback(async () => {
    const sessionResult = await apiRequest<{ sessions: Session[] }>("/api/auth/sessions");
    setSessions(sessionResult.sessions);
    if (initial.activeOrganizationId) {
      const jobs: Array<Promise<unknown>> = [];
      if (canManageMembers) {
        jobs.push(apiRequest<{ memberships: Membership[] }>("/api/auth/memberships").then((result) => setMemberships(result.memberships)));
        jobs.push(apiRequest<{ invitations: Invitation[] }>("/api/auth/invitations").then((result) => setInvitations(result.invitations)));
      } else {
        setMemberships([]);
        setInvitations([]);
      }
      if (canViewAudit) {
        jobs.push(apiRequest<{ events: AuditEvent[] }>("/api/auth/audit").then((result) => setAuditEvents(result.events)));
      } else {
        setAuditEvents([]);
      }
      await Promise.all(jobs);
    } else {
      setMemberships([]);
      setInvitations([]);
      setAuditEvents([]);
    }
  }, [canManageMembers, canViewAudit, initial.activeOrganizationId]);

  useEffect(() => {
    void loadData().catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить данные аккаунта");
    });
  }, [loadData]);

  async function perform(action: () => Promise<void>, successMessage: string) {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(successMessage);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Операция не выполнена");
    } finally {
      setPending(false);
    }
  }

  async function switchOrganization(organizationId: string) {
    await perform(async () => {
      await apiRequest("/api/auth/organization/switch", "POST", { organizationId });
      router.refresh();
    }, "Активная организация изменена.");
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== passwordConfirmation) {
      setError("Новые пароли не совпадают.");
      return;
    }
    await perform(async () => {
      await apiRequest("/api/auth/password/change", "POST", { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setPasswordConfirmation("");
      await loadData();
    }, "Пароль изменён. Остальные активные сессии отозваны.");
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await perform(async () => {
      const result = await apiRequest<{ invitationPath: string }>("/api/auth/invitations", "POST", { email, role: inviteRole });
      setInvitationUrl(new URL(result.invitationPath, window.location.origin).toString());
      setEmail("");
      await loadData();
    }, "Приглашение создано. Передайте ссылку адресату по защищённому каналу.");
  }

  async function updateMember(membershipId: string, patch: { role?: Role; status?: MembershipStatus }) {
    await perform(async () => {
      await apiRequest(`/api/auth/memberships/${membershipId}`, "PATCH", patch);
      await loadData();
    }, "Права участника обновлены.");
  }

  async function revokeInvitation(invitationId: string) {
    await perform(async () => {
      await apiRequest(`/api/auth/invitations/${invitationId}`, "PATCH", {});
      await loadData();
    }, "Приглашение отозвано.");
  }

  async function issuePasswordReset(userId: string) {
    await perform(async () => {
      const result = await apiRequest<{ resetPath: string }>("/api/auth/password-reset", "POST", { userId });
      setPasswordResetUrl(new URL(result.resetPath, window.location.origin).toString());
    }, "Одноразовая ссылка создана. Передайте её пользователю по подтверждённому защищённому каналу.");
  }

  async function revokeSession(sessionId: string) {
    await perform(async () => {
      await apiRequest(`/api/auth/sessions/${sessionId}`, "DELETE");
      await loadData();
    }, "Сессия отозвана.");
  }

  async function logout(all = false) {
    await perform(async () => {
      await apiRequest(all ? "/api/auth/logout-all" : "/api/auth/logout", "POST", {});
      router.replace("/");
      router.refresh();
    }, all ? "Все сессии завершены." : "Вы вышли из системы.");
  }

  return (
    <main className="account-page">
      <header className="account-page__header">
        <Link className="account-page__brand" href="/">Снабжение <span>ЛИЧНЫЙ КАБИНЕТ</span></Link>
        <Link className="account-page__back" href="/">К демонстрации</Link>
      </header>
      <div className="account-layout">
        <section className="account-card">
          <p className="auth-card__eyebrow">УЧЁТНАЯ ЗАПИСЬ</p>
          <h1>{initial.user.name}</h1>
          <p className="account-card__muted">{initial.user.email}</p>
          {initial.memberships.length > 0 ? (
            <label className="auth-form__field account-org-switch">
              <span>Активная организация</span>
              <select
                value={initial.activeOrganizationId ?? ""}
                onChange={(event) => void switchOrganization(event.target.value)}
                disabled={pending}
              >
                <option value="" disabled>Выберите организацию</option>
                {initial.memberships.map((membership) => (
                  <option key={membership.id} value={membership.organizationId}>
                    {membership.organizationName} — {roleLabels[membership.role]}
                  </option>
                ))}
              </select>
            </label>
          ) : <p className="account-card__muted">Нет активного членства в организации. Обратитесь к администратору.</p>}
          {initial.activeRole ? <p className="account-card__role">Роль: {roleLabels[initial.activeRole]}</p> : null}
          <div className="account-card__actions">
            <button type="button" className="auth-form__submit" onClick={() => void logout(false)} disabled={pending}>Выйти</button>
            <button type="button" className="account-button account-button--quiet" onClick={() => void logout(true)} disabled={pending}>Завершить все сессии</button>
          </div>
        </section>

        {error ? <p className="auth-form__error account-message" role="alert">{error}</p> : null}
        {notice ? <p className="auth-form__success account-message" role="status">{notice}</p> : null}

        <section className="account-card">
          <h2>Смена пароля</h2>
          <form className="auth-form" onSubmit={changePassword}>
            <label className="auth-form__field"><span>Текущий пароль</span><input type="password" autoComplete="current-password" required maxLength={128} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
            <label className="auth-form__field"><span>Новый пароль (не менее 15 символов)</span><input type="password" autoComplete="new-password" required minLength={15} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            <label className="auth-form__field"><span>Повтор нового пароля</span><input type="password" autoComplete="new-password" required minLength={15} maxLength={128} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} /></label>
            <button className="auth-form__submit" type="submit" disabled={pending}>Изменить пароль</button>
          </form>
        </section>

        <section className="account-card">
          <div className="account-card__heading"><h2>Активность входов</h2><button className="account-button account-button--quiet" type="button" onClick={() => void loadData()} disabled={pending}>Обновить</button></div>
          <div className="account-list">
            {sessions.map((session) => (
              <article className="account-list__item" key={session.id}>
                <div>
                  <strong>{session.current ? "Текущая сессия" : "Сессия"}</strong>
                  <p>Создана: {formatDate(session.createdAt)}</p>
                  <p>Последняя активность: {formatDate(session.lastSeenAt)}</p>
                  <p>Истекает: {formatDate(session.expiresAt)}</p>
                  {session.revokedAt ? <span className="account-card__muted">Отозвана: {formatDate(session.revokedAt)}</span> : null}
                </div>
                {!session.revokedAt ? <button className="account-button account-button--danger" type="button" disabled={pending} onClick={() => void revokeSession(session.id)}>Отозвать</button> : null}
              </article>
            ))}
            {sessions.length === 0 ? <p className="account-card__muted">Сессии не найдены.</p> : null}
          </div>
        </section>

        {canViewAudit && initial.activeOrganizationId ? (
          <section className="account-card">
            <h2>Журнал безопасности</h2>
            <div className="account-list">
              {auditEvents.map((event) => (
                <article className="account-list__item" key={event.id}>
                  <div><strong>{event.eventType}</strong><p>{event.actorUser ? `${event.actorUser.name} · ${event.actorUser.email}` : "Системное событие"}</p><p>{formatDate(event.createdAt)}</p></div>
                </article>
              ))}
              {auditEvents.length === 0 ? <p className="account-card__muted">Записей пока нет.</p> : null}
            </div>
            <p className="auth-form__hint">Показаны последние 100 событий активной организации. История доступна только для чтения.</p>
          </section>
        ) : null}

        {canManageMembers && initial.activeOrganizationId ? (
          <>
            <section className="account-card">
              <h2>Пригласить участника</h2>
              <form className="account-invite-form" onSubmit={createInvitation}>
                <label className="auth-form__field"><span>Email участника</span><input type="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
                <label className="auth-form__field"><span>Роль</span><select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}>{allowedInviteRoles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></label>
                <button className="auth-form__submit" type="submit" disabled={pending}>Создать приглашение</button>
              </form>
              {invitationUrl ? (
                <div className="account-invitation-link">
                  <label className="auth-form__field"><span>Одноразовая ссылка — передайте её адресату</span><input readOnly value={invitationUrl} onFocus={(event) => event.currentTarget.select()} /></label>
                  <button className="account-button" type="button" onClick={() => void navigator.clipboard.writeText(invitationUrl)}>Копировать ссылку</button>
                </div>
              ) : null}
              {passwordResetUrl ? (
                <div className="account-invitation-link">
                  <label className="auth-form__field"><span>Ссылка сброса пароля — передайте её пользователю</span><input readOnly value={passwordResetUrl} onFocus={(event) => event.currentTarget.select()} /></label>
                  <button className="account-button" type="button" onClick={() => void navigator.clipboard.writeText(passwordResetUrl)}>Копировать ссылку</button>
                </div>
              ) : null}
            </section>

            <section className="account-card">
              <h2>Участники организации</h2>
              <div className="account-list">
                {memberships.map((membership) => {
                  const roleOptions = initial.activeRole === "OWNER" ? roles : allowedInviteRoles;
                  const canEditPrivileged = initial.activeRole === "OWNER" || !["OWNER", "ADMIN"].includes(membership.role);
                  return (
                    <article className="account-list__item account-member" key={membership.id}>
                      <div><strong>{membership.user.name}</strong><p>{membership.user.email}</p><p>{membership.status === "ACTIVE" ? "Активен" : "Приостановлен"}</p></div>
                      <div className="account-member__controls">
                        <select aria-label={`Роль ${membership.user.email}`} value={membership.role} disabled={pending || !canEditPrivileged} onChange={(event) => void updateMember(membership.id, { role: event.target.value as Role })}>
                          {roleOptions.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}
                        </select>
                        {canEditPrivileged ? (
                          <button className="account-button account-button--quiet" type="button" disabled={pending} onClick={() => void updateMember(membership.id, { status: membership.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" })}>
                            {membership.status === "ACTIVE" ? "Приостановить" : "Активировать"}
                          </button>
                        ) : <span className="account-card__muted">Только владелец</span>}
                        <button
                          className="account-button account-button--quiet"
                          type="button"
                          disabled={pending || (initial.activeRole !== "OWNER" && ["OWNER", "ADMIN"].includes(membership.role))}
                          onClick={() => void issuePasswordReset(membership.user.id)}
                          title={initial.activeRole !== "OWNER" && ["OWNER", "ADMIN"].includes(membership.role) ? "Сброс пароля владельца или администратора доступен только владельцу" : undefined}
                        >Сбросить пароль</button>
                      </div>
                    </article>
                  );
                })}
                {memberships.length === 0 ? <p className="account-card__muted">Нет участников.</p> : null}
              </div>
            </section>

            <section className="account-card">
              <h2>Приглашения</h2>
              <div className="account-list">
                {invitations.map((invitation) => (
                  <article className="account-list__item" key={invitation.id}>
                    <div><strong>{invitation.email}</strong><p>{roleLabels[invitation.role]} · создано {formatDate(invitation.createdAt)}</p><p>Истекает: {formatDate(invitation.expiresAt)}</p><p>{invitation.acceptedAt ? "Принято" : invitation.revokedAt ? "Отозвано" : new Date(invitation.expiresAt) <= new Date() ? "Истекло" : "Ожидает принятия"}</p></div>
                    {!invitation.acceptedAt && !invitation.revokedAt && new Date(invitation.expiresAt) > new Date() ? <button className="account-button account-button--danger" type="button" disabled={pending} onClick={() => void revokeInvitation(invitation.id)}>Отозвать</button> : null}
                  </article>
                ))}
                {invitations.length === 0 ? <p className="account-card__muted">Приглашений пока нет.</p> : null}
              </div>
              <p className="auth-form__hint">Отправка email пока не настроена: передавайте одноразовые ссылки только по проверенному защищённому каналу.</p>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
