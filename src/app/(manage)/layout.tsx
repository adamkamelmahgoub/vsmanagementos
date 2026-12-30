import { Sidebar, type NavGroup } from "@/components/sidebar";
import { requireStaff } from "@/lib/auth";
import { loadSession } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/permissions";
import { SECTIONS } from "@/lib/sections";

export default async function ManageLayout({ children }: LayoutProps<"/">) {
  const viewer = await requireStaff();
  const outdated = (await loadSession())?.outdated;

  const groups: NavGroup[] = [{ items: [{ href: "/today", label: "Today", icon: "today" }] }];
  for (const label of ["Team", "Business", "Setup"] as const) {
    const items: NavGroup["items"] = SECTIONS
      .filter((s) => s.group === label && viewer.can(s.area))
      .map((s) => ({ href: `/${s.area}`, label: s.title, icon: s.area }));
    if (label === "Team" && viewer.can("hours")) {
      items.splice(items.findIndex((i) => i.icon === "hours"), 0, { href: "/schedule", label: "Schedule", icon: "schedule" });
    }
    if (label === "Setup" && viewer.role === "owner") {
      items.push({ href: "/settings", label: "Settings", icon: "settings" });
    }
    if (items.length) groups.push({ label, items });
  }

  return (
    <div className="flex min-h-dvh flex-col gap-[18px] p-3 md:flex-row md:items-start md:p-[18px]">
      <Sidebar groups={groups} user={{ name: viewer.name, role: ROLE_LABEL[viewer.role] }} />
      <main className="flex min-w-0 flex-1 flex-col gap-5 px-1 pt-2 pb-6">
        {outdated ? (
          <div className="notice notice-bad" role="alert">
            The database is missing an update, so most screens cannot work yet. Run the pending database update in Supabase, then reload this page.
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
