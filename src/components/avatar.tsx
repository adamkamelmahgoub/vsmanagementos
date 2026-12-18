import { initials } from "./logo";

// Soft tints from the design. An agent keeps the same one everywhere.
const TINTS = ["#FFE7C2", "#D9E6FF", "#E3DBFF", "#CFF3EA", "#FFD9E8", "#FFE0D3"];

export function Avatar({ name, id, size = 48 }: { name: string; id: string; size?: number }) {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden="true"
      className="flex flex-none items-center justify-center rounded-full font-semibold"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.32),
        background: TINTS[n % TINTS.length], boxShadow: "inset 0 1px 0 rgba(255,255,255,.8)",
      }}
    >
      {initials(name)}
    </span>
  );
}
