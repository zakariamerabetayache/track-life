import Link from "next/link";
import { ChevronLeft, CalendarCheck } from "lucide-react";
import dashboardService from "@/services/dashboardService";
import HabitsDashboardView from "@/components/HabitsDashboardView";

function DashboardHeader() {
  return (
    <header className="border-b border-slate-800/80 bg-[#0B0F17]/90 backdrop-blur-md sticky top-0 z-30">
      <div className="mx-auto max-w-7xl px-4 sm:px-8 py-4 flex items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 hover:text-white transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
          Go Home
        </Link>

        <Link
          href="/one_day_dashboard"
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold bg-cyan-600 text-white hover:bg-cyan-500 transition-colors"
        >
          <CalendarCheck className="h-3.5 w-3.5" />
          Log Today
        </Link>
      </div>
    </header>
  );
}

export default async function Dashboard() {
  const data = await dashboardService.getBadHubbitsStatus();
  const habitsAnalytics = data?.habits_analytics || [];

  return (
    <div className="min-h-screen" style={{ background: "#0B0F17", color: "#f1f5f9" }}>
      <DashboardHeader />

      <main className="mx-auto max-w-7xl px-4 sm:px-8 py-8 space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Habits &amp; Discipline Dashboard
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Full clean streaks, slip/missed runs, 14-day history, and 7d/30d consistency per habit.
          </p>
        </div>

        <HabitsDashboardView habits={habitsAnalytics} />
      </main>
    </div>
  );
}
