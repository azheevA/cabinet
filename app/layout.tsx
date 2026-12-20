import type { Metadata, Viewport } from "next";
import { QueryProvider } from "@/shared/providers/query-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Кабинет покупателя — Снабжение",
  description: "Статус обработки заявки № 853933, подбор товаров поставщиков, предварительная стоимость и учебный PDF-счёт.",
  applicationName: "Кабинет покупателя",
  robots: { index: false, follow: false },
  openGraph: {
    title: "Кабинет покупателя — Снабжение",
    description: "Заявка, предложение поставщиков и документы в одном месте.",
    type: "website",
    locale: "ru_RU"
  }
};

export const viewport: Viewport = {
  themeColor: "#f5f7fb",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
