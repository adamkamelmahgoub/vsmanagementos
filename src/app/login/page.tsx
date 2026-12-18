import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { missingEnv } from "@/lib/env";
import { homeFor } from "@/lib/permissions";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

const NOTICES: Record<string, string> = {
  paused: "This login is paused. Ask the owner to turn it back on.",
  removed: "This login has been removed.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const missing = missingEnv();
  const { reason } = await searchParams;

  if (!missing.length) {
    const viewer = await getViewer();
    if (viewer?.status === "active") redirect(homeFor(viewer.role));
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
      {missing.length ? (
        <div className="notice notice-bad w-full max-w-[420px]" role="alert">
          <strong>Setup is not finished.</strong> Add these to <code>.env.local</code> (or the Vercel
          project) and restart: {missing.join(", ")}.
        </div>
      ) : null}
      <LoginForm notice={typeof reason === "string" ? NOTICES[reason] : undefined} />
    </main>
  );
}
