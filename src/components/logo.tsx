export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div
        aria-hidden="true"
        className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] text-[13px] font-bold text-white"
        style={{
          background: "linear-gradient(180deg,#6B57F5,#4F3BE0)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.4),0 6px 14px rgba(79,59,224,.3)",
        }}
      >
        VS
      </div>
      <div className="text-base font-semibold tracking-[-0.01em]">Victory Sync</div>
    </div>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
