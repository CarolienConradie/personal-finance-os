import "@fontsource-variable/manrope";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/legacy/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal Finance OS",
  description: "A calm, private view of your money.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
