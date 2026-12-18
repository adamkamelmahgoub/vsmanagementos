import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 px-1.5 pt-2.5">
      <div className="min-w-0">
        {subtitle ? <div className="text-sm font-medium text-ink-3">{subtitle}</div> : null}
        <h1 className="mt-1 mb-0 text-[30px] font-bold tracking-[-0.03em] break-words md:text-[38px]">{title}</h1>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2.5">{children}</div> : null}
    </div>
  );
}
