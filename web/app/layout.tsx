import type { Metadata } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";
export const metadata: Metadata = {
  title: "DeFiFlow · no-code agentic workflows for the AVAX ecosystem",
  description:
    "DeFiFlow is no-code agentic workflow automation for the AVAX ecosystem. Build a loan protection workflow with an AI agent, replay it over real crashes and enforce it with a contract on Avalanche Fuji.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions (e.g. translators) add classes to <html> before React
    // loads; this only ignores attribute differences on this one element.
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
