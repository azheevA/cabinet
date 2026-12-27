import Link from "next/link";
import { LoginForm } from "@/features/auth/ui/auth-form";

export const metadata = { title: "Вход", robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ passwordReset?: string }> }) {
  const params = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-card__brand" href="/">Снабжение <span>ЛИЧНЫЙ КАБИНЕТ</span></Link>
        <p className="auth-card__eyebrow">ЗАЩИЩЁННЫЙ ДОСТУП</p>
        <h1>Войти в кабинет</h1>
        <p className="auth-card__description">Используйте учётную запись вашей организации.</p>
        {params.passwordReset === "1" ? <p className="auth-form__success" role="status">Пароль изменён. Войдите с новым паролем.</p> : null}
        <LoginForm />
        <Link className="auth-card__back" href="/">Вернуться к демонстрации</Link>
      </section>
    </main>
  );
}
