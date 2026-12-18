/**
 * Placeholders shown the moment a link is clicked, while the server fetches the page's data.
 * They keep the shape of a typical screen (title, a row of figures, a list) so nothing jumps
 * when the real page arrives.
 */
const bar = "rounded-full bg-[rgba(20,20,43,.08)] motion-safe:animate-pulse";

function Lines({ rows }: { rows: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="tile flex items-center gap-4 px-4 py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className={`${bar} h-4 w-[min(260px,70%)]`} />
            <div className={`${bar} h-3 w-[min(180px,50%)]`} />
          </div>
          <div className={`${bar} h-9 w-20 flex-none`} />
        </div>
      ))}
    </>
  );
}

export function ManageSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 px-1.5 pt-2.5">
        <div className={`${bar} h-4 w-32`} />
        <div className={`${bar} h-9 w-[min(280px,70%)]`} />
      </div>
      <div className="glass grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-4 p-6">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3">
            <div className={`${bar} h-3.5 w-24`} />
            <div className={`${bar} h-7 w-20`} />
          </div>
        ))}
      </div>
      <section className="glass flex flex-col gap-2.5 p-[22px]">
        <div className={`${bar} mx-1 mb-1 h-5 w-40`} />
        <Lines rows={4} />
      </section>
    </div>
  );
}

export function AgentSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 px-1">
        <div className={`${bar} h-4 w-36`} />
        <div className={`${bar} h-8 w-32`} />
      </div>
      <div className="glass flex flex-col items-center gap-4 !rounded-[32px] p-6">
        <div className={`${bar} h-4 w-24`} />
        <div className="h-[150px] w-[150px] rounded-full bg-[rgba(20,20,43,.08)] motion-safe:animate-pulse" />
        <div className={`${bar} h-11 w-full max-w-[300px]`} />
      </div>
      <section className="glass flex flex-col gap-2.5 !rounded-[26px] p-[22px]">
        <Lines rows={3} />
      </section>
    </div>
  );
}
