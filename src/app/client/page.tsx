import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { asRange, ClientResults } from "@/components/client-results";
import { Logo } from "@/components/logo";
import { requireViewer } from "@/lib/auth";
import { pageStart, parsePage } from "@/lib/client-page";
import { homeFor } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getBasics } from "@/lib/team";

export const metadata: Metadata = { title: "Results" };

/** A client's own results. The database function returns only the client this login belongs to. */
export default async function ClientHome({ searchParams }: PageProps<"/client">) {
  const viewer = await requireViewer();
  if (viewer.role !== "client_viewer") redirect(homeFor(viewer.role));
  const { range } = await searchParams;
  const { today } = await getBasics();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_client_page", { p_from: pageStart(today), p_to: today });
  const page = parsePage(data);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1100px] flex-col gap-[18px] p-5">
      <header className="glass flex items-center justify-between gap-4 !rounded-full py-2 pr-2.5 pl-3.5">
        <Logo />
        <div className="flex items-center gap-3 text-[15px] font-semibold">
          <span className="hidden sm:inline">{viewer.name}</span>
          <form action="/auth/signout" method="post">
            <button className="btn btn-secondary btn-sm">Log out</button>
          </form>
        </div>
      </header>
      {page ? <ClientResults page={page} range={asRange(range)} base="/client" /> : (
        <div className="glass p-[22px] text-[15px] text-ink-2">
          Your login works, but it is not linked to a client yet. Ask your Victory Sync contact to finish setting it up.
        </div>
      )}
    </div>
  );
}
