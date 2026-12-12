import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Loader2 } from "lucide-react";
import { useState } from "react";
import { type DemoPerson, demoPeople } from "@/shared/auth";
import { cn } from "@/shared/lib/utils";

const ORDER = ["Jayanagar", "Whitefield", "Hebbal", "Head office"];

/** Demo deploy only: sign in as one of the seeded hospital staff, no password. Grouped by branch
 *  so judges can see what each role sees: a consultant, a ward nurse, a superintendent. */
export function TryAs({
  onPick,
}: {
  onPick: (person: DemoPerson) => Promise<void>;
}) {
  const people = useQuery({
    queryKey: ["demo-people"],
    queryFn: demoPeople,
    staleTime: 300_000,
    retry: false,
  });
  const [busy, setBusy] = useState<string | null>(null);
  if (!people.data?.length) return null;
  const groups = [...new Set(people.data.map((p) => p.branch))].sort(
    (a, b) => ((ORDER.indexOf(a) + 99) % 99) - ((ORDER.indexOf(b) + 99) % 99),
  );
  return (
    <section
      aria-labelledby="try-as"
      className="mt-6 rounded-2xl bg-black/[0.03] p-3 ring-1 ring-black/5"
    >
      <h2
        id="try-as"
        className="px-1.5 pb-1 text-[13px] font-semibold text-foreground"
      >
        Try as someone at the hospital
      </h2>
      <p className="px-1.5 pb-2 text-[12.5px] text-muted-foreground">
        Demo only. Each person sees only their own patients.
      </p>
      <div className="flex max-h-[340px] flex-col gap-3 overflow-y-auto pr-1">
        {groups.map((branch) => (
          <div key={branch}>
            <p className="px-1.5 pb-1 text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              {branch}
            </p>
            <ul className="flex flex-col gap-1">
              {people.data
                .filter((p) => p.branch === branch)
                .map((p) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setBusy(p.key);
                        void onPick(p).finally(() => setBusy(null));
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-left shadow-[0_1px_2px_rgb(0_0_0/0.05)] transition hover:-translate-y-px hover:shadow-md disabled:opacity-60",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-foreground">
                          {p.name}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted-foreground">
                          {p.designation_label} · {p.where}
                        </span>
                      </span>
                      {busy === p.key ? (
                        <Loader2
                          className="size-4 animate-spin text-muted-foreground"
                          aria-hidden
                        />
                      ) : (
                        <ChevronRight
                          className="size-4 text-muted-foreground"
                          aria-hidden
                        />
                      )}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
