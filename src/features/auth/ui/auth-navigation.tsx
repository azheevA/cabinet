"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type SessionResponse = {
  authenticated?: boolean;
  user?: { name: string; email: string };
  capabilities?: string[];
};

export function AuthNavigation() {
  const router = useRouter();
  const [session, setSession] = useState<SessionResponse | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
      .then((response) => response.json() as Promise<SessionResponse>)
      .then((data) => { if (alive) setSession(data); })
      .catch(() => { if (alive) setSession({ authenticated: false }); });
    return () => { alive = false; };
  }, []);

  async function logout() {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (response.ok) {
      setSession({ authenticated: false });
      router.refresh();
    }
  }

  if (!session) return <span className="topbar__login-link" aria-label="Проверка сессии">Аккаунт…</span>;
  if (!session.authenticated) return <Link className="topbar__login-link" href="/login">Войти</Link>;

  return (
    <div className="topbar__auth-nav">
      {session.capabilities?.includes("view_procurement") ? <Link className="topbar__login-link" href="/procurement">Закупки</Link> : null}
      <Link className="topbar__login-link" href="/account" title={session.user?.email}>Аккаунт</Link>
      <button className="topbar__logout" type="button" onClick={() => void logout()}>Выйти</button>
    </div>
  );
}
