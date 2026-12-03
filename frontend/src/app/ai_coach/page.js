"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  Plus,
  Trash2,
  Sparkles,
  Brain,
  Activity,
  FileText,
  RefreshCw,
  MessageSquare,
} from "lucide-react";
import { toast } from "sonner";
import { aiCoachApi } from "@/features/aiCoach/api/aiCoach.api";
import AiChatPanel from "@/features/aiCoach/components/AiChatPanel";

export default function AiCoachPage() {
  const [conversations, setConversations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [memory, setMemory] = useState({ facts: [], indexed_documents: [] });
  const [weeklyReviews, setWeeklyReviews] = useState([]);
  const [newFact, setNewFact] = useState("");
  const [newFactCat, setNewFactCat] = useState("goal");
  const [generatingReview, setGeneratingReview] = useState(false);
  const [activeTab, setActiveTab] = useState("diagnostics");

  const applySidebarData = useCallback(([convRes, diagRes, memRes, revRes]) => {
    const list = convRes.data || [];
    setConversations(list);
    setSelectedId((prev) => prev ?? (list[0]?.id || null));
    setDiagnostics(diagRes.data || null);
    setMemory(memRes.data || { facts: [], indexed_documents: [] });
    setWeeklyReviews(revRes.data || []);
  }, []);

  const fetchSidebarBundle = useCallback(
    () =>
      Promise.all([
        aiCoachApi.listConversations(),
        aiCoachApi.getDiagnostics(30),
        aiCoachApi.getMemory(),
        aiCoachApi.listWeeklyReviews(),
      ]),
    []
  );

  const loadSidebarData = useCallback(async () => {
    try {
      const results = await fetchSidebarBundle();
      applySidebarData(results);
    } catch (err) {
      toast.error(err.message || "Failed to load AI Coach data");
    }
  }, [fetchSidebarBundle, applySidebarData]);

  useEffect(() => {
    let cancelled = false;
    fetchSidebarBundle()
      .then((results) => {
        if (!cancelled) applySidebarData(results);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err.message || "Failed to load AI Coach data");
      });
    return () => {
      cancelled = true;
    };
  }, [fetchSidebarBundle, applySidebarData]);

  const handleNewConversation = async () => {
    try {
      const res = await aiCoachApi.createConversation();
      const conv = res.data;
      setConversations((prev) => [conv, ...prev]);
      setSelectedId(conv.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteConversation = async (id, e) => {
    e.stopPropagation();
    try {
      await aiCoachApi.deleteConversation(id);
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (selectedId === id) setSelectedId(next[0]?.id || null);
        return next;
      });
      toast.success("Conversation deleted");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddMemoryFact = async (e) => {
    e.preventDefault();
    if (!newFact.trim()) return;
    try {
      const res = await aiCoachApi.addMemoryFact({ category: newFactCat, fact: newFact.trim() });
      setMemory((prev) => ({ ...prev, facts: [res.data, ...(prev.facts || [])] }));
      setNewFact("");
      toast.success("Memory fact saved");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteFact = async (id) => {
    try {
      await aiCoachApi.deleteMemoryFact(id);
      setMemory((prev) => ({ ...prev, facts: (prev.facts || []).filter((f) => f.id !== id) }));
      toast.success("Memory fact removed");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleGenerateWeeklyReview = async () => {
    if (!diagnostics?.current_week) return;
    setGeneratingReview(true);
    try {
      const { year, week_number } = diagnostics.current_week;
      await aiCoachApi.generateWeeklyReview(year, week_number);
      const revRes = await aiCoachApi.listWeeklyReviews();
      setWeeklyReviews(revRes.data || []);
      toast.success(`Weekly Review generated for Week ${week_number}`);
    } catch (err) {
      toast.error(err.message || "Could not generate weekly review");
    } finally {
      setGeneratingReview(false);
    }
  };

  const totalIndexedDocs = (memory.indexed_documents || []).reduce((s, d) => s + d.count, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F17] text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-[#0B0F17]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
              Home
            </Link>
            <div className="h-4 w-px bg-slate-800" />
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              <h1 className="text-sm sm:text-base font-bold text-white">AI Coach &amp; Memory Studio</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="hidden sm:inline rounded-full border border-slate-800 bg-[#111827] px-2.5 py-1">
              RAG Vectors: <strong className="text-cyan-400">{totalIndexedDocs}</strong>
            </span>
            <span className="hidden sm:inline rounded-full border border-slate-800 bg-[#111827] px-2.5 py-1">
              Long-Term Facts: <strong className="text-indigo-400">{memory.facts?.length || 0}</strong>
            </span>
            <button
              onClick={loadSidebarData}
              className="p-1.5 rounded-lg border border-slate-800 bg-[#111827] hover:text-white transition-colors"
              title="Refresh diagnostics & memory"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Studio */}
      <div className="flex-1 mx-auto max-w-[1440px] w-full grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Left: Conversations Sidebar */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#0d1320] flex flex-col max-h-60 lg:max-h-[calc(100vh-56px)]">
          <div className="p-3 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Conversations
            </span>
            <button
              onClick={handleNewConversation}
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" /> New
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {conversations.length === 0 ? (
              <p className="text-xs text-slate-500 p-3">No conversations yet. Start asking below!</p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 cursor-pointer transition-colors ${
                    selectedId === c.id
                      ? "bg-cyan-600/15 border border-cyan-500/30 text-white"
                      : "hover:bg-slate-800/50 text-slate-300 border border-transparent"
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <MessageSquare className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{c.title}</p>
                      <p className="text-[10px] text-slate-500">
                        {new Date(c.last_message_at).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDeleteConversation(c.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-900/40 text-slate-500 hover:text-red-400 transition-all"
                    title="Delete conversation"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Center: Streaming AI Chat */}
        <section className="lg:col-span-5 flex flex-col h-[65vh] lg:h-[calc(100vh-56px)] border-b lg:border-b-0 lg:border-r border-slate-800/80">
          <AiChatPanel
            conversationId={selectedId}
            onConversationChange={setSelectedId}
            onConversationsUpdated={loadSidebarData}
          />
        </section>

        {/* Right: Live Diagnostics, Long-Term Memory & Weekly Reviews */}
        <aside className="lg:col-span-4 bg-[#0d1320] flex flex-col lg:h-[calc(100vh-56px)]">
          <div className="flex border-b border-slate-800/80 text-xs">
            {[
              { id: "diagnostics", label: "Diagnostics", icon: Activity },
              { id: "memory", label: "Memory", icon: Brain },
              { id: "reviews", label: "Weekly AI", icon: FileText },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 font-medium border-b-2 transition-colors ${
                    active
                      ? "border-cyan-400 text-cyan-300 bg-cyan-950/20"
                      : "border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {activeTab === "diagnostics" && diagnostics && (
              <>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5 space-y-2">
                  <p className="font-semibold text-white">7-Day Momentum Snapshot</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-[#0B0F17] p-2.5 border border-slate-800/80">
                      <p className="text-[10px] text-slate-400">Goals Completion</p>
                      <p className="text-base font-bold text-cyan-400">
                        {diagnostics.momentum.last_7_days.goals_pct ?? "—"}%
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0B0F17] p-2.5 border border-slate-800/80">
                      <p className="text-[10px] text-slate-400">Prayer Consistency</p>
                      <p className="text-base font-bold text-emerald-400">
                        {diagnostics.momentum.last_7_days.prayer_pct ?? "—"}%
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0B0F17] p-2.5 border border-slate-800/80">
                      <p className="text-[10px] text-slate-400">Avg Sleep</p>
                      <p className="text-base font-bold text-indigo-400">
                        {diagnostics.momentum.last_7_days.avg_sleep_hours ?? "—"}h
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#0B0F17] p-2.5 border border-slate-800/80">
                      <p className="text-[10px] text-slate-400">Avg Work / Day</p>
                      <p className="text-base font-bold text-amber-400">
                        {diagnostics.momentum.last_7_days.avg_work_hours ?? "—"}h
                      </p>
                    </div>
                  </div>
                </div>

                {/* Sleep Impact */}
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5 space-y-2">
                  <p className="font-semibold text-white">Sleep → Next-Day Impact (30d)</p>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-emerald-950/20 border border-emerald-500/20 p-2.5">
                      <p className="font-semibold text-emerald-300">Good Sleep</p>
                      <p className="text-slate-300 mt-1">
                        Goals: {diagnostics.sleep_impact_correlation.good_sleep.next_day_goals_pct ?? "—"}%
                      </p>
                      <p className="text-slate-300">
                        Fajr: {diagnostics.sleep_impact_correlation.good_sleep.next_day_fajr_pct ?? "—"}%
                      </p>
                    </div>
                    <div className="rounded-lg bg-rose-950/20 border border-rose-500/20 p-2.5">
                      <p className="font-semibold text-rose-300">Short / Late Sleep</p>
                      <p className="text-slate-300 mt-1">
                        Goals: {diagnostics.sleep_impact_correlation.short_or_late_sleep.next_day_goals_pct ?? "—"}%
                      </p>
                      <p className="text-slate-300">
                        Fajr: {diagnostics.sleep_impact_correlation.short_or_late_sleep.next_day_fajr_pct ?? "—"}%
                      </p>
                    </div>
                  </div>
                </div>

                {/* Streaks at Risk */}
                {diagnostics.streaks_at_risk_today?.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3.5 space-y-2">
                    <p className="font-semibold text-amber-300">Streaks Pending Today</p>
                    <div className="space-y-1">
                      {diagnostics.streaks_at_risk_today.map((h) => (
                        <div key={h.name} className="flex justify-between text-[11px]">
                          <span className="text-slate-200">{h.name}</span>
                          <span className="text-amber-300 font-semibold">{h.current_clean_streak}d streak</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Weakest Prayer */}
                {diagnostics.weakest_prayer && (
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-3.5 space-y-1">
                    <p className="font-semibold text-white">Biggest Prayer Bottleneck</p>
                    <p className="text-slate-300">
                      {diagnostics.weakest_prayer.prayer}:{" "}
                      <strong className="text-rose-400">
                        {diagnostics.weakest_prayer.completion_pct ?? "—"}%
                      </strong>{" "}
                      ({diagnostics.weakest_prayer.completed}/{diagnostics.weakest_prayer.tracked_days} days)
                    </p>
                  </div>
                )}
              </>
            )}

            {activeTab === "memory" && (
              <>
                <form onSubmit={handleAddMemoryFact} className="rounded-xl border border-slate-800 bg-[#111827] p-3 space-y-2">
                  <p className="font-semibold text-white">Teach Your Coach</p>
                  <div className="flex gap-2">
                    <select
                      value={newFactCat}
                      onChange={(e) => setNewFactCat(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2 py-1.5 text-xs text-slate-200"
                    >
                      <option value="goal">Goal</option>
                      <option value="pattern">Pattern</option>
                      <option value="preference">Preference</option>
                      <option value="constraint">Constraint</option>
                    </select>
                    <input
                      value={newFact}
                      onChange={(e) => setNewFact(e.target.value)}
                      placeholder="e.g. Target 7.5h sleep & wake before Fajr"
                      className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-100"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-cyan-600 hover:bg-cyan-500 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    Save Long-Term Fact
                  </button>
                </form>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Remembered Facts Across All Chats
                  </p>
                  {(memory.facts || []).length === 0 ? (
                    <p className="text-slate-500">Facts will appear automatically as you chat.</p>
                  ) : (
                    memory.facts.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-xl border border-slate-800 bg-[#111827] p-2.5 flex items-start justify-between gap-2"
                      >
                        <div>
                          <span className="inline-block rounded bg-indigo-950/70 text-indigo-300 px-1.5 py-0.5 text-[10px] uppercase mb-1">
                            {f.category}
                          </span>
                          <p className="text-slate-200 leading-relaxed">{f.fact}</p>
                        </div>
                        <button
                          onClick={() => handleDeleteFact(f.id)}
                          className="p-1 text-slate-500 hover:text-red-400"
                          title="Forget"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {activeTab === "reviews" && (
              <div className="space-y-3">
                <button
                  onClick={handleGenerateWeeklyReview}
                  disabled={generatingReview || !diagnostics?.current_week}
                  className="w-full rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 py-2.5 px-3 text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {generatingReview
                    ? "Generating Weekly Review..."
                    : `Generate Review for Week ${diagnostics?.current_week?.week_number ?? ""}`}
                </button>

                {weeklyReviews.length === 0 ? (
                  <p className="text-slate-500">No AI weekly reviews generated yet.</p>
                ) : (
                  weeklyReviews.map((rev) => (
                    <div key={rev.id} className="rounded-xl border border-slate-800 bg-[#111827] p-3.5 space-y-2">
                      <p className="font-semibold text-cyan-300">
                        Week {rev.week?.week_number}, {rev.week?.year}
                      </p>
                      <p className="text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {rev.summary_text}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
