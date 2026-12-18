import type { Metadata } from "next";
import { notFound } from "next/navigation";

// Tabs that are not built yet. Each is replaced by its real screen in its phase.
const TABS: Record<string, { title: string; phase: number }> = {
  hours: { title: "Hours", phase: 2 },
  results: { title: "Results", phase: 4 },
  pay: { title: "Pay", phase: 3 },
};

export async function generateMetadata({ params }: PageProps<"/agent/[tab]">): Promise<Metadata> {
  return { title: TABS[(await params).tab]?.title };
}

export default async function AgentTab({ params }: PageProps<"/agent/[tab]">) {
  const tab = TABS[(await params).tab];
  if (!tab) notFound();
  return (
    <>
      <h1 className="mx-1 mt-4 mb-0 text-[32px] font-bold tracking-[-0.025em]">{tab.title}</h1>
      <div className="glass p-[22px] text-[15px] text-ink-3">
        This screen is not built yet. It arrives in phase {tab.phase} of the build.
      </div>
    </>
  );
}
