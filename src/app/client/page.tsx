import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { requireViewer } from "@/lib/auth";
import { homeFor } from "@/lib/permissions";

export const metadata: Metadata = { title: "Results" };

export default async function ClientHome() {
  const viewer = await requireViewer();
  if (viewer.role !== "client_viewer") redirect(homeFor(viewer.role));
  return (
    <div className="mx-auto flex min-h-dvh max-w-[900px] flex-col gap-[18px] p-5">
      <header className="glass flex items-center justify-between gap-4 !rounded-full py-2 pr-2.5 pl-3.5">
        <Logo />
        <form action="/auth/signout" method="post">
          <button className="btn btn-secondary btn-sm">Log out</button>
        </form>
      </header>
      <h1 className="mx-1 mt-4 mb-0 text-[32px] font-bold tracking-[-0.025em]">Hi {viewer.name.split(" ")[0]}</h1>
      <div className="glass p-[22px] text-[15px] text-ink-3">
        Your login works. Your results and reports arrive in phase 5 of the build.
      </div>
    </div>
  );
}
