import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "클래스결 · 한 반 운영",
  description: "학생의 하루 이야기와 교사의 관찰을 잇는 우리 반 기록 공간",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}</body>
    </html>
  );
}
