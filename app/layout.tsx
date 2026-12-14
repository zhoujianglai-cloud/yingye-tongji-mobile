import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const title = "营业额统计工具";
  const description = "在手机浏览器中合并钉钉记录与日流水，生成营业额统计表。";
  return {
    title,
    description,
    icons: { icon: "/favicon.svg" },
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: `${origin}/og-glass.png`, width: 1200, height: 630, alt: "营业额统计工具" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${origin}/og-glass.png`],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head><link rel="stylesheet" href="/glass36.css" /></head>
      <body>
        <div id="root">{children}</div>
        <canvas id="scene" aria-hidden="true" />
        <canvas id="lenses" aria-hidden="true" />
        <script type="module" src="/glass36.js" />
      </body>
    </html>
  );
}




