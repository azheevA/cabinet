import Link from "next/link";
import { ResetPasswordForm } from "@/features/auth/ui/auth-form";

export const metadata = { title: "Сброс пароля", robots: { index: false, follow: false } };

export default function ResetPasswordPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-card__brand" href="/">Снабжение <span>ЛИЧНЫЙ КАБИНЕТ</span></Link>
        <p className="auth-card__eyebrow">БЕЗОПАСНОСТЬ УЧЁТНОЙ ЗАПИСИ</p>
        <h1>Задать новый пароль</h1>
        <p className="auth-card__description">Одноразовая ссылка действует 30 минут. После успешного сброса все активные сессии будут отозваны.</p>
        <ResetPasswordForm />
        <Link className="auth-card__back" href="/login">Вернуться ко входу</Link>
      </section>
    </main>
  );
}
