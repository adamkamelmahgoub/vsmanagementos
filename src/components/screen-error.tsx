"use client";

/** Shown in place of a screen that could not be loaded, so a failure never looks like an empty page. */
export default function ScreenError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="glass flex max-w-[560px] flex-col items-start gap-4 p-6" role="alert">
      <h1 className="m-0 text-xl font-semibold tracking-[-0.01em]">This screen could not be loaded</h1>
      <p className="m-0 text-[15px] text-ink-2">Nothing was lost. Try again, and tell the owner if it keeps happening.</p>
      <button type="button" className="btn btn-primary" onClick={() => retry()}>Try again</button>
    </div>
  );
}
