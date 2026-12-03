"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  GitCompareArrows,
  Rewind,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import Logo from "./Logo";
import "./site.css";

const tabs = [
  { href: "/playground", label: "Playground", hint: "Build with the agent", Icon: Workflow },
  { href: "/backtest", label: "Backtest", hint: "Replay real crashes", Icon: Rewind },
  { href: "/runs", label: "Runs", hint: "Compare results", Icon: GitCompareArrows },
  { href: "/onchain", label: "On-chain", hint: "Guardian and contract", Icon: ShieldCheck },
];

export default function SiteNav() {
  const path = usePathname();
  return (
    <header className="site-head">
      <Link href="/" className="brand" aria-label="DeFiFlow home">
        <Logo />
        <b>DeFiFlow</b>
      </Link>
      <nav className="site-tabs" aria-label="Main">
        {tabs.map(({ href, label, hint, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? "page" : undefined}
          >
            <Icon size={17} />
            <span>
              {label}
              <small>{hint}</small>
            </span>
          </Link>
        ))}
      </nav>
    </header>
  );
}
