import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import ThemeBootstrapper from "@/components/ThemeBootstrapper";
import { APPEARANCE_ANTI_FLASH_SCRIPT } from "@/lib/appearanceTheme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Torres & Silva Advogados | Portal de Gestão & Cliente",
  description: "Acompanhamento processual transparente, envio de documentos e gestão de prazos do escritório Torres & Silva Advogados. Em total conformidade com a LGPD.",
  icons: {
    icon: [
      { url: "/favicon.png?v=2", type: "image/png", sizes: "64x64" },
      { url: "/favicon.ico?v=2" },
    ],
    shortcut: "/favicon.png?v=2",
    apple: "/logo-ts-shield.png?v=2",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_ANTI_FLASH_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeBootstrapper />
        {children}
      </body>
    </html>
  );
}
