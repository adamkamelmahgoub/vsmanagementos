import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { homeFor } from "@/lib/permissions";

export default async function Home() {
  const viewer = await requireViewer();
  redirect(homeFor(viewer.role));
}
