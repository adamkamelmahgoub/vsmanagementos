"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/agent", label: "Today" },
  { href: "/agent/hours", label: "Hours" },
  { href: "/agent/results", label: "Results" },
  { href: "/agent/pay", label: "Pay" },
];

/** Tabs in the top bar on a computer, a floating pill at the bottom on a phone. */
export function AgentTabs({ variant }: { variant: "top" | "bottom" }) {
  const path = usePathname();
  return (
    <nav
      aria-label={variant === "top" ? "Main" : "Main, bottom"}
      className={variant === "top"
        ? "ml-3 hidden gap-1 md:flex"
        : "glass fixed inset-x-5 bottom-5 z-20 grid grid-cols-4 gap-0.5 !rounded-full p-1.5 md:hidden"}
    >
      {TABS.map((t) => {
        const on = path === t.href;
        return (
          <Link
            key={t.href} href={t.href} aria-current={on ? "page" : undefined}
            className={`flex min-h-[46px] items-center justify-center rounded-full px-5 text-[15px] font-semibold no-underline ${on ? "bg-ink text-white hover:text-white" : "text-ink-3 hover:text-ink-3"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
