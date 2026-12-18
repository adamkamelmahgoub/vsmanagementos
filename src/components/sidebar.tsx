"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { initials, Logo } from "./logo";

export type NavGroup = { label?: string; items: { href: string; label: string; icon: string }[] };

function NavList({ groups, user }: { groups: NavGroup[]; user: { name: string; role: string } }) {
  const path = usePathname();
  return (
    <>
      {/* The links take the space that is left and scroll inside it, without a scroll bar, so the person and Log out always stay in view. */}
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-[3px] overflow-y-auto">
      {groups.map((group, i) => (
        <div key={group.label ?? i} className="flex flex-col gap-[3px]">
          {group.label ? <div className="nav-section">{group.label}</div> : null}
          {group.items.map((item) => (
            <Link
              key={item.href} href={item.href} className="nav-item"
              aria-current={path === item.href || path.startsWith(`${item.href}/`) ? "page" : undefined}
            >
              <Icon name={item.icon} />
              {item.label}
            </Link>
          ))}
        </div>
      ))}
      </div>
      <div className="tile mt-2 flex flex-none items-center gap-2.5 p-2.5">
        <div className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-white" aria-hidden="true">
          {initials(user.name)}
        </div>
        <div className="min-w-0 flex-1 text-sm leading-[1.3] font-semibold">
          <div className="truncate" title={user.name}>{user.name}</div>
          <div className="truncate text-[13px] font-normal text-ink-2">{user.role}</div>
        </div>
        <form action="/auth/signout" method="post">
          <button className="btn btn-secondary btn-sm !min-h-9 !px-3 !text-[13px]">Log out</button>
        </form>
      </div>
    </>
  );
}

/** Floating glass sidebar on desktop, a top bar with a drawer on phones. */
export function Sidebar(props: { groups: NavGroup[]; user: { name: string; role: string } }) {
  // The drawer is open only for the page it was opened on, so following a link closes it.
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const setOpen = (v: boolean) => setOpenAt(v ? path : null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenAt(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <nav
        aria-label="Main"
        className="glass sticky top-[18px] hidden h-[calc(100dvh-36px)] w-[236px] flex-none flex-col gap-[3px] overflow-hidden !rounded-[30px] px-3 pt-5 pb-3 md:flex"
      >
        <div className="flex-none px-2.5 pb-4"><Logo /></div>
        <NavList {...props} />
      </nav>

      <div className="glass sticky top-3 z-20 flex items-center justify-between !rounded-full py-2 pr-2 pl-3.5 md:hidden">
        <Logo />
        <button
          className="btn btn-secondary !h-11 !w-11 !p-0" aria-label="Open menu" aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="menu" size={20} />
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-30 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 border-0 bg-[rgba(20,20,43,0.25)]" aria-label="Close menu" onClick={() => setOpen(false)} />
          <nav
            aria-label="Main"
            className="glass absolute inset-y-3 left-3 flex w-[min(280px,calc(100vw-24px))] flex-col gap-[3px] overflow-hidden !rounded-[30px] px-3 pt-4 pb-3"
            style={{ background: "linear-gradient(135deg,rgba(255,255,255,.92),rgba(255,255,255,.8))" }}
          >
            <div className="flex flex-none items-center justify-between px-2.5 pb-3">
              <Logo />
              <button className="btn btn-secondary !h-11 !w-11 !p-0" aria-label="Close menu" onClick={() => setOpen(false)}>
                <Icon name="close" size={20} />
              </button>
            </div>
            <NavList {...props} />
          </nav>
        </div>
      ) : null}
    </>
  );
}
