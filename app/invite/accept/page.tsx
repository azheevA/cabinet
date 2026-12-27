import Link from "next/link";
import { InvitationAcceptForm } from "@/features/auth/ui/auth-form";

export const metadata = { title: "Приглашение в организацию", robots: { index: false, follow: false } };

export default function InvitationAcceptPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-card__brand" href="/">Снабжение <span>ЛИЧНЫЙ КАБИНЕТ</span></Link>
        <p className="auth-card__eyebrow">ПРИГЛАШЕНИЕ</p>
        <h1>Присоединиться к организации</h1>
        <p className="auth-card__description">Создайте учётную запись, чтобы принять приглашение. Ссылка действует ограниченное время и может быть использована один раз.</p>
        <InvitationAcceptForm />
        <Link className="auth-card__back" href="/login">Уже есть учётная запись? Войти</Link>
      </section>
    </main>
  );
}
