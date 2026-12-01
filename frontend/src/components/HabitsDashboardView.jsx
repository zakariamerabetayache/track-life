"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Flame,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Trophy,
  TrendingUp,
  CalendarDays,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import PreviousStreaks from "@/components/PreviousStreaks";

const FILTERS = [
  { key: "all", label: "All Habits" },
  { key: "missed", label: "Slipping / Missed" },
  { key: "clean", label: "On Clean Streak" },
  { key: "pending", label: "Pending Today" },
];

const SORTS = [
  { key: "attention", label: "Needs Attention First" },
  { key: "streak", label: "Longest Active Clean" },
  { key: "rate", label: "Highest Clean Rate" },
];

function StatusPill({ status, activeRun }) {
  if (status === "clean") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 border border-emerald-500/30">
        <CheckCircle2 className="h-3 w-3" />
        Clean Today
      </span>
    );
  }
  if (activeRun?.type === "missed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300 border border-rose-500/30">
        <AlertTriangle className="h-3 w-3" />
        Slipping · {activeRun.count}d
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 border border-amber-500/30">
      <Clock className="h-3 w-3" />
      Pending Today
    </span>
  );
}

function RecentStrip({ days }) {
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Last 14 Days
        </span>
        <div className="flex items-center gap-2.5 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-emerald-500" /> Clean
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-rose-500" /> Missed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs border border-amber-400 bg-amber-500/20" /> Today
          </span>
        </div>
      </div>

      <div className="grid grid-cols-14 gap-1">
        {days.map((d) => {
          let cls = "bg-slate-800/70 border-slate-800";
          let label = "Not tracked";
          if (d.status === "clean") {
            cls = "bg-emerald-500 border-emerald-400/60 shadow-[0_0_8px_rgba(16,185,129,0.35)]";
            label = "Clean";
          } else if (d.status === "missed") {
            cls = "bg-rose-500/85 border-rose-400/60";
            label = "Missed / Relapsed";
          } else if (d.status === "pending") {
            cls = "bg-amber-500/20 border-amber-400/70";
            label = "Pending today";
          }

          return (
            <div
              key={d.date}
              title={`${d.date} — ${label}`}
              className={`h-5 rounded border transition-transform hover:scale-110 ${cls}`}
            />
          );
        })}
      </div>
    </div>
  );
}

function HabitAnalyticsCard({ habit }) {
  const activeRun = habit.active_run || { type: "pending", count: 0 };
  const isMissedRun = activeRun.type === "missed";
  const isCleanRun = activeRun.type === "clean";

  return (
    <article
      className="rounded-2xl p-5 flex flex-col justify-between transition-all hover:border-slate-700"
      style={{ background: "#111827", border: "1px solid #1f2937" }}
    >
      <div>
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isMissedRun
                  ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                  : isCleanRun
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                    : "bg-slate-800 border-slate-700 text-slate-400"
              }`}
            >
              {isMissedRun ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <Flame className="h-5 w-5" />
              )}
            </div>

            <div className="min-w-0">
              <h2 className="font-bold text-base text-white truncate">{habit.name}</h2>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <CalendarDays className="h-3 w-3" />
                {habit.tracked_since ? `Since ${habit.tracked_since}` : "Not tracked yet"}
              </p>
            </div>
          </div>

          <StatusPill status={habit.today_status} activeRun={activeRun} />
        </div>

        {/* Hero Active Run Banner */}
        <div
          className={`mt-4 rounded-xl px-4 py-3 border flex items-center justify-between gap-3 ${
            isMissedRun
              ? "bg-rose-950/35 border-rose-500/30"
              : isCleanRun
                ? "bg-emerald-950/35 border-emerald-500/30"
                : "bg-slate-900/80 border-slate-800"
          }`}
        >
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {isMissedRun
                ? "Current Slip / Missed Run"
                : isCleanRun
                  ? "Current Clean Streak"
                  : "Current Status"}
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              {isMissedRun
                ? `Relapsed ${activeRun.date_from} → ${activeRun.date_to}`
                : isCleanRun
                  ? habit.today_status === "clean"
                    ? `Active through today (${activeRun.date_to})`
                    : `Running from ${activeRun.date_from} · log today`
                  : "Log your first day on One Day Dashboard"}
            </p>
          </div>

          <div
            className={`text-2xl font-black tabular-nums shrink-0 ${
              isMissedRun
                ? "text-rose-400"
                : isCleanRun
                  ? "text-emerald-400"
                  : "text-slate-500"
            }`}
          >
            {isMissedRun ? `-${activeRun.count}d` : isCleanRun ? `+${activeRun.count}d` : "0d"}
          </div>
        </div>

        {/* 14-day Strip */}
        <RecentStrip days={habit.recent_days || []} />

        {/* 4 Key Stats */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-slate-900/90 border border-slate-800/80 p-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Clean Rate</p>
            <p className="text-lg font-extrabold text-cyan-300 mt-0.5 tabular-nums">
              {habit.clean_rate}%
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {habit.clean_days} clean / {habit.missed_days} missed
            </p>
          </div>

          <div className="rounded-xl bg-slate-900/90 border border-slate-800/80 p-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">7d / 30d Rate</p>
            <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
              {habit.last_7_days?.rate ?? 0}%
              <span className="text-xs font-medium text-slate-500 ml-1.5">
                / {habit.last_30_days?.rate ?? 0}%
              </span>
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              7d: {habit.last_7_days?.clean ?? 0}/{habit.last_7_days?.total ?? 0} days
            </p>
          </div>

          <div className="rounded-xl bg-slate-900/90 border border-slate-800/80 p-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Trophy className="h-3 w-3 text-amber-400" /> Best Clean
            </p>
            <p className="text-lg font-extrabold text-emerald-400 mt-0.5 tabular-nums">
              {habit.best_clean_streak}d
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Avg run: {habit.avg_clean_streak}d
            </p>
          </div>

          <div className="rounded-xl bg-slate-900/90 border border-slate-800/80 p-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Repeat className="h-3 w-3 text-rose-400" /> Worst Slip
            </p>
            <p className="text-lg font-extrabold text-rose-400 mt-0.5 tabular-nums">
              {habit.worst_missed_streak}d
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {habit.relapse_count} {habit.relapse_count === 1 ? "relapse" : "relapses"}
            </p>
          </div>
        </div>
      </div>

      {/* Alternating Clean vs Missed Run Timeline */}
      <PreviousStreaks runs={habit.timeline_runs || []} />
    </article>
  );
}

export default function HabitsDashboardView({ habits = [] }) {
  const [filter, setFilter] = useState("all");
  const [sortBy, setSortBy] = useState("attention");

  const summary = useMemo(() => {
    const totalClean = habits.reduce((s, h) => s + (h.clean_days || 0), 0);
    const totalDays = habits.reduce((s, h) => s + (h.total_tracked_days || 0), 0);
    const overallRate = totalDays > 0 ? Math.round((totalClean / totalDays) * 100) : 0;
    const cleanTodayCount = habits.filter((h) => h.today_status === "clean").length;
    const slippingCount = habits.filter((h) => h.active_run?.type === "missed").length;
    const topHabit = habits.reduce(
      (best, h) => (h.best_clean_streak > (best?.best_clean_streak ?? -1) ? h : best),
      null
    );
    return { overallRate, totalClean, totalDays, cleanTodayCount, slippingCount, topHabit };
  }, [habits]);

  const visibleHabits = useMemo(() => {
    const filtered = habits.filter((h) => {
      if (filter === "missed") return h.active_run?.type === "missed";
      if (filter === "clean") return h.active_run?.type === "clean";
      if (filter === "pending") return h.today_status === "pending";
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "streak") return b.current_clean_streak - a.current_clean_streak;
      if (sortBy === "rate") return b.clean_rate - a.clean_rate;
      // "attention": slipping longest first, then pending, then shortest clean streak
      if (a.current_missed_streak !== b.current_missed_streak) {
        return b.current_missed_streak - a.current_missed_streak;
      }
      if (a.today_status !== b.today_status) {
        return a.today_status === "pending" ? -1 : 1;
      }
      return a.clean_rate - b.clean_rate;
    });
  }, [habits, filter, sortBy]);

  if (habits.length === 0) {
    return (
      <div
        className="rounded-2xl p-12 text-center"
        style={{ background: "#111827", border: "1px dashed #334155" }}
      >
        <p className="text-white font-semibold">No habits recorded yet</p>
        <p className="text-sm text-slate-400 mt-1">
          Add goals in the &quot;Habits&quot; category or log them in{" "}
          <Link href="/one_day_dashboard" className="text-cyan-400 underline">
            One Day Dashboard
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Overview KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl p-4" style={{ background: "#111827", border: "1px solid #1f2937" }}>
          <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5 text-cyan-400" /> Overall Clean Rate
          </p>
          <p className="text-2xl font-black text-cyan-300 mt-1 tabular-nums">{summary.overallRate}%</p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {summary.totalClean} / {summary.totalDays} tracked days
          </p>
        </div>

        <div className="rounded-2xl p-4" style={{ background: "#111827", border: "1px solid #1f2937" }}>
          <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Today&apos;s Check-ins
          </p>
          <p className="text-2xl font-black text-emerald-400 mt-1 tabular-nums">
            {summary.cleanTodayCount} / {habits.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {habits.length - summary.cleanTodayCount} pending today
          </p>
        </div>

        <div className="rounded-2xl p-4" style={{ background: "#111827", border: "1px solid #1f2937" }}>
          <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" /> Currently Slipping
          </p>
          <p className="text-2xl font-black text-rose-400 mt-1 tabular-nums">
            {summary.slippingCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {summary.slippingCount === 0 ? "All habits clean or fresh" : "Needs bounce-back today"}
          </p>
        </div>

        <div className="rounded-2xl p-4" style={{ background: "#111827", border: "1px solid #1f2937" }}>
          <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-400" /> Best Record
          </p>
          <p className="text-2xl font-black text-amber-400 mt-1 tabular-nums">
            {summary.topHabit?.best_clean_streak ?? 0}d
          </p>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            {summary.topHabit?.name || "—"}
          </p>
        </div>
      </div>

      {/* Filter & Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(({ key, label }) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/50"
                    : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 outline-none"
        >
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              Sort: {s.label}
            </option>
          ))}
        </select>
      </div>

      {/* Cards Grid */}
      {visibleHabits.length === 0 ? (
        <div
          className="rounded-2xl p-8 text-center text-sm text-slate-400"
          style={{ background: "#111827", border: "1px solid #1f2937" }}
        >
          No habits match this filter.
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {visibleHabits.map((habit) => (
            <HabitAnalyticsCard key={habit.id ?? habit.name} habit={habit} />
          ))}
        </div>
      )}
    </div>
  );
}
