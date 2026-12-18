import "server-only";
import { redirect } from "next/navigation";

/** Ends a server action by going back to a screen, carrying an error or a success message. */
export function finish(path: string, error?: string | null, ok?: string): never {
  const join = path.includes("?") ? "&" : "?";
  if (error) redirect(`${path}${join}error=${encodeURIComponent(error)}`);
  redirect(ok ? `${path}${join}ok=${encodeURIComponent(ok)}` : path);
}

/** A text field from a form, trimmed. */
export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** A number field, or null when it is empty or not a number. */
export function numberField(form: FormData, name: string): number | null {
  const raw = field(form, name);
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
