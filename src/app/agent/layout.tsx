import { redirect } from "next/navigation";
import { AgentTabs } from "@/components/agent-tabs";
import { initials, Logo } from "@/components/logo";
import { requireViewer } from "@/lib/auth";
import { homeFor } from "@/lib/permissions";

export default async function AgentLayout({ children }: LayoutProps<"/agent">) {
  const viewer = await requireViewer();
  if (viewer.role !== "agent") redirect(homeFor(viewer.role));

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1200px] flex-col gap-[18px] p-5 pb-28 md:pb-5">
      <header className="glass flex items-center gap-4 !rounded-full py-2 pr-2.5 pl-3.5">
        <Logo />
        <AgentTabs variant="top" />
        <div className="ml-auto flex items-center gap-2.5 text-[15px] font-semibold">
          <span className="hidden sm:inline">{viewer.name}</span>
          <span aria-hidden="true" className="hidden h-10 w-10 items-center justify-center rounded-full bg-[#FFE7C2] text-[13px] sm:flex">
            {initials(viewer.name)}
          </span>
          <form action="/auth/signout" method="post">
            <button className="btn btn-secondary btn-sm">Log out</button>
          </form>
        </div>
      </header>
      <main className="flex flex-1 flex-col gap-4">{children}</main>
      <AgentTabs variant="bottom" />
    </div>
  );
}
