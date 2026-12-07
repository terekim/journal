import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "A journal that writes back",
  description: "Write tonight. Wake up understanding yourself a little better.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
