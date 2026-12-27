"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { preserveOpaqueTokenFromHash } from "../model/url-fragment";

async function sendJson(url: string, payload: Record<string, unknown>) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "same-origin",
  });
  const body = await response.json().catch(() => ({})) as { message?: string };
  if (!response.ok) throw new Error(body.message ?? "Не удалось выполнить запрос");
  return body;
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await sendJson("/api/auth/login", { email, password });
      router.replace("/");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось войти");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label className="auth-form__field">
        <span>Email</span>
        <input autoComplete="username" type="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label className="auth-form__field">
        <span>Пароль</span>
        <input autoComplete="current-password" type="password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      {error ? <p className="auth-form__error" role="alert">{error}</p> : null}
      <button className="auth-form__submit" type="submit" disabled={pending}>{pending ? "Входим…" : "Войти"}</button>
      <p className="auth-form__hint">Регистрация открыта только по приглашению от владельца или администратора организации.</p>
    </form>
  );
}

export function InvitationAcceptForm() {
  const router = useRouter();
  const [invitationToken, setInvitationToken] = useState("");
  const [tokenLoaded, setTokenLoaded] = useState(false);
  useEffect(() => {
    // React Strict Mode replays effects in development. The first run captures
    // the token and removes the fragment; later runs must preserve captured state.
    setInvitationToken((current) => preserveOpaqueTokenFromHash(window.location.hash, current));
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    setTokenLoaded(true);
  }, []);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [hasSession, setHasSession] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
      .then((response) => response.json() as Promise<{ authenticated?: boolean }>)
      .then((result) => { if (alive) setHasSession(Boolean(result.authenticated)); })
      .catch(() => { if (alive) setHasSession(false); })
      .finally(() => { if (alive) setSessionChecked(true); });
    return () => { alive = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!hasSession && password !== confirmation) {
      setError("Пароли не совпадают");
      return;
    }
    setPending(true);
    try {
      await sendJson("/api/auth/invitations/accept", hasSession ? { token: invitationToken } : { token: invitationToken, name, password });
      router.replace("/");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось принять приглашение");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {!sessionChecked ? <p className="auth-form__hint">Проверяем текущую сессию…</p> : hasSession ? (
        <p className="auth-form__hint">Вы вошли в систему. Приглашение будет принято для текущей учётной записи; её email должен совпадать с адресом приглашения.</p>
      ) : (
        <>
          <label className="auth-form__field"><span>Ваше имя</span><input autoComplete="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="auth-form__field"><span>Пароль (не менее 15 символов)</span><input autoComplete="new-password" type="password" required minLength={15} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label className="auth-form__field"><span>Повторите пароль</span><input autoComplete="new-password" type="password" required minLength={15} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
        </>
      )}
      {error ? <p className="auth-form__error" role="alert">{error}</p> : tokenLoaded && !invitationToken ? <p className="auth-form__error" role="alert">В ссылке отсутствует токен приглашения. Откройте полную ссылку из приглашения.</p> : null}
      <button className="auth-form__submit" type="submit" disabled={pending || !sessionChecked || !tokenLoaded || !invitationToken}>{pending ? "Принимаем…" : "Принять приглашение"}</button>
      <p className="auth-form__hint">Если у вас уже есть учётная запись, сначала войдите под email, на который отправлено приглашение, затем откройте ссылку повторно.</p>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const [resetToken, setResetToken] = useState("");
  const [tokenLoaded, setTokenLoaded] = useState(false);
  useEffect(() => {
    // Keep this idempotent when React Strict Mode replays the effect after
    // the sensitive fragment has already been removed from the address bar.
    setResetToken((current) => preserveOpaqueTokenFromHash(window.location.hash, current));
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    setTokenLoaded(true);
  }, []);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmation) {
      setError("Пароли не совпадают");
      return;
    }
    setPending(true);
    try {
      await sendJson("/api/auth/password-reset/confirm", { token: resetToken, newPassword: password });
      router.replace("/login?passwordReset=1");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось изменить пароль");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label className="auth-form__field"><span>Новый пароль</span><input autoComplete="new-password" type="password" required minLength={15} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label className="auth-form__field"><span>Повторите пароль</span><input autoComplete="new-password" type="password" required minLength={15} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      {error ? <p className="auth-form__error" role="alert">{error}</p> : tokenLoaded && !resetToken ? <p className="auth-form__error" role="alert">В ссылке отсутствует токен сброса пароля. Откройте полную ссылку.</p> : null}
      <button className="auth-form__submit" type="submit" disabled={pending || !tokenLoaded || !resetToken}>{pending ? "Сохраняем…" : "Сохранить новый пароль"}</button>
    </form>
  );
}
