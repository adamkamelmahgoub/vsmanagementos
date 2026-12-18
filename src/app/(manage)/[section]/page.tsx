import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireArea } from "@/lib/auth";
import { SECTIONS } from "@/lib/sections";

// Screens that are not built yet. Each one is replaced by its real screen in its phase.
const find = (slug: string) => SECTIONS.find((s) => s.area === slug && s.phase > 1);

export async function generateMetadata({ params }: PageProps<"/[section]">): Promise<Metadata> {
  return { title: find((await params).section)?.title };
}

export default async function SectionPage({ params }: PageProps<"/[section]">) {
  const section = find((await params).section);
  if (!section) notFound();
  await requireArea(section.area);

  return (
    <>
      <PageHeader title={section.title} subtitle={section.subtitle} />
      <div className="glass p-[22px]">
        <div className="tile px-4 py-3.5 text-[15px] text-ink-3">
          This screen is not built yet. It arrives in phase {section.phase} of the build.
        </div>
      </div>
    </>
  );
}
