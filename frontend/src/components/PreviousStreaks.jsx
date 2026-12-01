"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Flame, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";

function RunHoverCard({ run, children }) {
  const isMissed = run?.type === "missed";
  return (
    <HoverCard openDelay={120} closeDelay={80}>
      <HoverCardTrigger>{children}</HoverCardTrigger>

      <HoverCardContent className="w-60 rounded-xl border-slate-800 bg-slate-950 text-slate-100">
        <div className="space-y-2">
          <h4 className="flex items-center gap-1.5 font-semibold text-sm">
            {isMissed ? (
              <AlertTriangle className="h-4 w-4 text-rose-400" />
            ) : (
              <Flame className="h-4 w-4 text-emerald-400" />
            )}
            <span>
              {run?.count} {run?.count === 1 ? "Day" : "Days"}{" "}
              {isMissed ? "Missed / Relapsed" : "Clean"}
            </span>
          </h4>

          <div className="space-y-1 text-xs text-slate-400">
            <p>
              <span className="font-medium text-slate-200">From:</span>{" "}
              {run?.date_from || "N/A"}
            </p>
            <p>
              <span className="font-medium text-slate-200">To:</span>{" "}
              {run?.date_to || "N/A"}
            </p>
          </div>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

/** Displays alternating Clean (+) and Missed/Relapsed (-) runs in newest-first order. */
export default function PreviousStreaks({ runs, streaks }) {
  const items = runs ?? (streaks || []).map((s) => ({ ...s, type: "clean" }));
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;

    setCanScrollLeft(el.scrollLeft > 0);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el) return;

    el.addEventListener("scroll", updateScrollState);
    window.addEventListener("resize", updateScrollState);

    return () => {
      el.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
    };
  }, [updateScrollState, items.length]);

  const scroll = (direction) => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: direction * 200, behavior: "smooth" });
  };

  if (!items.length) {
    return (
      <div className="mt-4 pt-3 border-t border-slate-800/80 text-xs text-slate-500">
        No finalized runs yet. Check today on One Day Dashboard to start tracking.
      </div>
    );
  }

  return (
    <div className="mt-4 pt-3 border-t border-slate-800/80">
      <div className="mb-2.5 flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Clean vs. Missed Timeline (Newest → Oldest)
        </p>

        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="outline"
            className="h-6 w-6 rounded-full border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
            onClick={() => scroll(-1)}
            disabled={!canScrollLeft}
            aria-label="Scroll left"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="h-6 w-6 rounded-full border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
            onClick={() => scroll(1)}
            disabled={!canScrollRight}
            aria-label="Scroll right"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1 scroll-smooth"
      >
        {items.map((run, index) => {
          const isMissed = run.type === "missed";
          return (
            <div key={`${run.type}-${run.date_from}-${index}`} className="flex shrink-0 items-center gap-1.5">
              <RunHoverCard run={run}>
                <span
                  className={`inline-flex items-center justify-center h-7 rounded-full px-2.5 text-xs font-bold tabular-nums transition-transform hover:scale-105 cursor-pointer ${
                    isMissed
                      ? "bg-rose-500/15 text-rose-300 border border-rose-500/40 hover:bg-rose-500/25"
                      : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25"
                  }`}
                >
                  {isMissed ? `-${run.count}d` : `+${run.count}d`}
                </span>
              </RunHoverCard>

              {index !== items.length - 1 && (
                <div className="h-[1.5px] w-3 rounded-full bg-slate-700" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
