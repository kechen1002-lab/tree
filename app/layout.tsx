import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ASCII 圣诞树 · 写下心愿，张手绽放",
  description:
    "写下一句圣诞愿望并保存，张开手掌或点击按钮，让 3D 英文字母粒子圣诞树化作星光雨雾，重新排列成你的愿望。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#060d20",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600&family=Nunito:wght@300;400;500&display=swap"
        />
        <link
          rel="preconnect"
          href="https://fontsapi.zeoseven.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fontsapi.zeoseven.com/989/main/result.css"
        />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
