"use client";

import React, { useState, useEffect, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Settings, LayoutGrid, Bell, BookOpen, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import WeekNavigator from "@/components/WeekNavigator";
import WeekProgress from "@/components/WeekProgress";
import WeekGoals from "@/components/WeekGoals";
import { Button } from "@/components/ui/button";

// Union literal types: only these exact string values are valid
type AuthState = "checking" | "locked" | "unlocked";
type NavigateDirection = "prev" | "next";

// Data shapes matching the backend Week response
interface Category {
  id: number;
  name: string;
  color: string;
}

interface Goal {
  id: number;
  title: string;
  times_a_day: number;
  is_fixed: boolean;
  category?: Category | null;
}

interface Completion {
  id: number;
  occurrence_index: number;
}

interface DayGoal {
  id: number;
  day_of_week: number;
  time_from?: string | null;
  time_to?: string | null;
  goal?: Goal | null;
  completions?: Completion[];
}

interface DailyInsight {
  id: number;
  day_of_week: number;
  sleep_time?: string | null;
  wake_up_time?: string | null;
  work_hours?: number | null;
}

interface Week {
  id: number;
  year: number;
  week_number: number;
  start_date: string;
  end_date: string;
  day_goals?: DayGoal[];
  daily_insights?: DailyInsight[];
}

interface TimeTrackingDashboardProps {
  dayGoals: DayGoal[] | undefined;
  dailyInsights: DailyInsight[] | undefined;
}

const TimeTrackingDashboard = dynamic<TimeTrackingDashboardProps>(
  () => import("@/components/TimeTrackingDashboard"),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 w-full animate-pulse rounded-xl bg-muted/40 border flex items-center justify-center text-sm text-muted-foreground" >
        Loading analytics...
      </div>
    ),
  }
);

const AUTH_EVENT = "tracklife-auth";

function subscribeAuth(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(AUTH_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(AUTH_EVENT, callback);
  };
}

function getAuthSnapshot(): AuthState {
  return localStorage.getItem("isloggedin") === "00" ? "unlocked" : "locked";
}

function getAuthServerSnapshot(): AuthState {
  return "checking";
}

export default function Home() {
  // Explicit generics needed when initial state is null (otherwise TS infers null forever)
  const [week, setWeek] = useState<Week | null>(null);
  const [error, setError] = useState<string | null>(null);
  const authState = useSyncExternalStore(subscribeAuth, getAuthSnapshot, getAuthServerSnapshot);

  // Type inference: TS automatically infers boolean and string from initial values
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const handleLogin = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (password === "00") {
      localStorage.setItem("isloggedin", "00");
      window.dispatchEvent(new Event(AUTH_EVENT));
      setPasswordError("");
    } else {
      setPasswordError("Incorrect password");
      setPassword("");
    }
  };

  const loadCurrentWeek = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getCurrentWeek();
      setWeek(res.data as Week);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load week");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authState !== "unlocked") return;
    let cancelled = false;

    api
      .getCurrentWeek()
      .then((res) => {
        if (!cancelled) {
          setWeek(res.data as Week);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load week");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authState]);

  const handleNavigate = async (direction: NavigateDirection) => {
    if (!week) return;
    try {
      setLoading(true);
      const res = await api.navigateWeek(week.year, week.week_number, direction);
      setWeek(res.data as Week);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to navigate week");
    } finally {
      setLoading(false);
    }
  };

  const getOverallProgress = (): number => {
    if (!week?.day_goals || week.day_goals.length === 0) return 0;
    let totalCheckboxes = 0;
    let completedCheckboxes = 0;
    week.day_goals.forEach((dg) => {
      totalCheckboxes += dg.goal?.times_a_day || 1;
      completedCheckboxes += dg.completions?.length || 0;
    });
    return totalCheckboxes === 0
      ? 0
      : Math.round((completedCheckboxes / totalCheckboxes) * 100);
  };

  if (authState === "checking") {
    return null;
  }

  if (authState === "locked") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4" >
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-8 shadow-xl"
        >
          <h1 className="text-2xl font-bold text-center" > Track Life </h1>

          < p className="text-sm text-muted-foreground text-center" >
            Enter your password to continue
          </p>

          < input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)
            }
            placeholder="Enter password"
            autoFocus
            className="w-full h-12 rounded-lg border bg-background px-4 text-center outline-none focus:ring-2 focus:ring-primary"
          />

          {passwordError && (
            <p className="text-sm text-destructive text-center" >
              {passwordError}
            </p>
          )
          }

          <Button type="submit" className="w-full" >
            Unlock
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" >
      {/* Header */}
      < header className="sticky top-0 z-50 border-b border-border/40 bg-background/80 backdrop-blur-xl" >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between" >
          <div className="flex items-center gap-3" >
            <img
              src="/icon.svg"
              alt="Track Life Logo"
              className="h-9 w-9 rounded-lg shrink-0 object-contain shadow-sm"
            />
            <h1 className="text-xl font-bold tracking-tight" > Track Life </h1>
          </div>
          < nav className="flex items-center gap-2" >
            <Link href="/dashboard" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <LayoutGrid className="h-4 w-4" />
                <span className="hidden sm:inline" > Dashboard </span>
              </Button>
            </Link>
            < Link href="/goals" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <LayoutGrid className="h-4 w-4" />
                <span className="hidden sm:inline" > Goals </span>
              </Button>
            </Link>
            < Link href="/categories" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <Settings className="h-4 w-4" />
                <span className="hidden sm:inline" > Categories </span>
              </Button>
            </Link>
            < Link href="/reminders" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <Bell className="h-4 w-4" />
                <span className="hidden sm:inline" > Reminders </span>
              </Button>
            </Link>
            < Link href="/reminders_display" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <Bell className="h-4 w-4" />
                <span className="hidden sm:inline" > Reminders Display </span>
              </Button>
            </Link>
            < Link href="/one_day_dashboard" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <Bell className="h-4 w-4" />
                <span className="hidden sm:inline" > One Day Dashboard </span>
              </Button>
            </Link>
            < Link href="/daily_insights" >
              <Button variant="ghost" size="sm" className="gap-2" >
                <BookOpen className="h-4 w-4" />
                <span className="hidden sm:inline" > Daily Insights </span>
              </Button>
            </Link>
            < Link href="/ai_coach" >
              <Button
                variant="ghost"
                size="sm"
                className="gap-2 text-cyan-400 hover:text-cyan-300"
              >
                <Sparkles className="h-4 w-4" />
                <span className="hidden sm:inline" > AI Coach </span>
              </Button>
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6" >
        {error && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-4 text-destructive text-sm" >
            {error}
            < button onClick={loadCurrentWeek} className="ml-2 underline" >
              Retry
            </button>
          </div>
        )}

        {
          loading && !week ? (
            <div className="flex items-center justify-center py-24" >
              <div className="flex flex-col items-center gap-3" >
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                <p className="text-sm text-muted-foreground" > Loading week...</p>
              </div>
            </div>
          ) : week ? (
            <>
              <WeekNavigator
                week={week}
                onNavigate={handleNavigate}
                loading={loading}
              />
              <WeekGoals weekId={week.id} />

              < WeekProgress progress={getOverallProgress()} />

              <TimeTrackingDashboard
                dayGoals={week.day_goals}
                dailyInsights={week.daily_insights}
              />
            </>
          ) : null
        }
      </main>

      {/* Footer */}
      <footer className="border-t border-border/40 py-4 text-center text-xs text-muted-foreground" >
        Track Life — Stay Disciplined, Stay On Track
      </footer>
    </div>
  );
}
