import type { Metadata, Viewport } from "next";
import { QueryProvider } from "@/shared/providers/query-provider";
import "./globals.css";

const siteUrl = "https://buyer-cabinet-prisma-online.vercel.app";
const siteName = "Кабинет покупателя";
const pageTitle = "Кабинет покупателя — управление заказами и закупками";
const description =
  "Просматривайте заявки и статусы, сравнивайте предложения поставщиков, распределяйте объёмы и формируйте черновики заказов в одном интерфейсе.";
const socialImage = "/og/buyer-cabinet.png";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  referrer: "no-referrer",
  title: {
    default: pageTitle,
    template: "%s | Кабинет покупателя",
  },
  description,
  applicationName: siteName,
  category: "business",
  keywords: [
    "кабинет покупателя",
    "управление закупками",
    "управление заказами",
    "сравнение предложений поставщиков",
    "B2B procurement",
  ],
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: "/",
    siteName,
    title: pageTitle,
    description,
    images: [
      {
        url: socialImage,
        width: 1200,
        height: 630,
        alt: "Кабинет покупателя — управление заказами и закупками",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: pageTitle,
    description,
    images: [socialImage],
  },
};

export const viewport: Viewport = {
  themeColor: "#18395f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
