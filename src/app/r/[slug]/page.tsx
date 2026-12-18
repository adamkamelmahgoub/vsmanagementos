import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { asRange, ClientResults } from "@/components/client-results";
import { Logo } from "@/components/logo";
import { parsePage } from "@/lib/client-page";
import { env } from "@/lib/env";
import { addDays, businessDate } from "@/lib/pay-period";
import { AutoRefresh } from "./auto-refresh";

export const metadata: Metadata = { title: "Results", robots: { index: false, follow: false } };

/**
 * The public results page for one client. No login. It uses the public (anon) key, which can do
 * exactly one thing in the database: read the shared results of a client whose public page is on.
 */
export default async function PublicResults({ params, searchParams }: PageProps<"/r/[slug]">) {
  const { slug } = await params;
  const { range } = await searchParams;
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug) || !env.supabaseUrl || !env.supabaseAnonKey) notFound();

  const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Ask for a little more than a month, ending tomorrow in UTC so no time zone is cut short.
  // The page itself says what "today" is in company time.
  const until = addDays(businessDate(new Date(), "UTC"), 1);
  const { data } = await supabase.rpc("public_client_page", { p_slug: slug, p_from: addDays(until, -45), p_to: until });
  const page = parsePage(data);
  if (!page) notFound();

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1100px] flex-col gap-[18px] p-5">
      <header className="glass flex items-center justify-between gap-4 !rounded-full py-2 pr-4 pl-3.5">
        <Logo />
        <span className="text-sm text-ink-2">Updates by itself every minute</span>
      </header>
      <ClientResults page={page} range={asRange(range)} base={`/r/${slug}`} />
      <AutoRefresh seconds={60} />
    </div>
  );
}
