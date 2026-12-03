"use client";

import { useState, useEffect, useRef } from "react";
import {
  Send,
  Sparkles,
  Bot,
  User,
  Wrench,
  Check,
  X,
  Plus,
  Loader2,
  BookOpen,
  History,
} from "lucide-react";
import { toast } from "sonner";
import { aiCoachApi } from "../api/aiCoach.api";

const STARTER_PROMPTS = [
  "Analyze my last 30 days and tell me how to improve my situation",
  "How is my sleep affecting my next-day goals and Fajr prayer?",
  "Which habits am I slipping on right now and why?",
  "What did we discuss in previous conversations?",
];

const TOOL_LABELS = {
  get_improvement_diagnostics: "Analyzing 30d correlations & bottlenecks",
  get_range_summary: "Aggregating metrics & averages",
  get_habit_streaks: "Checking habit streaks & relapses",
  get_prayer_consistency: "Checking 5-prayer consistency",
  get_sleep_work_trends: "Inspecting sleep & work hours",
  get_day_breakdown: "Reading day breakdown",
  search_personal_memory: "Searching Hybrid RAG memory",
  list_past_conversations: "Recalling past conversations",
  propose_create_reminder: "Preparing reminder draft",
  propose_log_daily_insight: "Preparing daily check-in draft",
};

/** Lightweight inline formatter for bold, code, and bullet lines without extra deps. */
function FormattedText({ text }) {
  if (!text) return null;
  const lines = text.split("\n");

  const renderInline = (line) => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith("**") && tok.endsWith("**")) {
        return <strong key={i} className="font-semibold text-white">{tok.slice(2, -2)}</strong>;
      }
      if (tok.startsWith("`") && tok.endsWith("`")) {
        return (
          <code key={i} className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-cyan-300 font-mono">
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <span key={i}>{tok}</span>;
    });
  };

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-200">
      {lines.map((raw, idx) => {
        const trimmed = raw.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <p key={idx} className="font-semibold text-cyan-300 pt-1 text-xs uppercase tracking-wide">
              {renderInline(trimmed.replace(/^#{1,3}\s+/, ""))}
            </p>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-cyan-400 shrink-0">•</span>
              <span>{renderInline(trimmed.replace(/^[-*•]\s+/, ""))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const match = trimmed.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-cyan-400 font-semibold shrink-0">{match[1]}</span>
              <span>{renderInline(match[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
}

export default function AiChatPanel({
  conversationId,
  onConversationChange,
  onConversationsUpdated,
  compact = false,
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [activeTools, setActiveTools] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [showConvPicker, setShowConvPicker] = useState(false);

  const endRef = useRef(null);
  const abortRef = useRef(null);
  const onConversationChangeRef = useRef(onConversationChange);
  const initialSelectedRef = useRef(Boolean(conversationId));

  useEffect(() => {
    onConversationChangeRef.current = onConversationChange;
  }, [onConversationChange]);

  // Load conversation list for compact drawer switcher
  useEffect(() => {
    aiCoachApi
      .listConversations()
      .then((res) => {
        const list = res.data || [];
        setConversations(list);
        if (!initialSelectedRef.current && list.length > 0) {
          initialSelectedRef.current = true;
          onConversationChangeRef.current?.(list[0].id);
        }
      })
      .catch(() => {});
  }, []);

  // Load messages when conversationId changes
  useEffect(() => {
    let cancelled = false;
    if (!conversationId) {
      Promise.resolve().then(() => {
        if (!cancelled) setMessages([]);
      });
      return () => {
        cancelled = true;
      };
    }
    Promise.resolve().then(() => {
      if (!cancelled) setLoadingHistory(true);
    });
    aiCoachApi
      .getConversation(conversationId)
      .then((res) => {
        if (cancelled) return;
        const rows = (res.data?.messages || []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          toolsUsed: m.tool_calls_json || [],
          citations: m.citations_json || [],
          proposedActions: m.proposed_actions_json || [],
        }));
        setMessages(rows);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });

    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeTools, streaming]);

  const handleNewChat = async () => {
    try {
      const res = await aiCoachApi.createConversation();
      const created = res.data;
      setConversations((prev) => [created, ...prev]);
      setMessages([]);
      setShowConvPicker(false);
      onConversationChange?.(created.id);
      onConversationsUpdated?.();
    } catch (err) {
      toast.error(err.message || "Could not create conversation");
    }
  };

  const handleSend = async (overrideText) => {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;

    setInput("");
    setStreaming(true);
    setActiveTools([]);

    const tempUserId = `u_${Date.now()}`;
    const tempAiId = `a_${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: "user", content: text },
      { id: tempAiId, role: "assistant", content: "", toolsUsed: [], citations: [], proposedActions: [] },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    let resolvedConvId = conversationId;

    try {
      await aiCoachApi.streamChat({
        conversationId,
        message: text,
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === "conversation" && ev.conversationId) {
            resolvedConvId = ev.conversationId;
            if (ev.conversationId !== conversationId) {
              onConversationChange?.(ev.conversationId);
            }
          } else if (ev.type === "tool_start") {
            setActiveTools((prev) => [...prev, { name: ev.name, done: false }]);
          } else if (ev.type === "tool_result") {
            setActiveTools((prev) =>
              prev.map((t) => (t.name === ev.name && !t.done ? { ...t, done: true } : t))
            );
          } else if (ev.type === "token" && ev.text) {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, content: m.content + ev.text } : m))
            );
          } else if (ev.type === "citations") {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, citations: ev.citations || [] } : m))
            );
          } else if (ev.type === "proposed_actions") {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, proposedActions: ev.actions || [] } : m))
            );
          } else if (ev.type === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId
                  ? {
                      ...m,
                      id: ev.assistantMessageId || m.id,
                      toolsUsed: ev.toolsUsed || [],
                      citations: ev.citations || m.citations,
                      proposedActions: ev.proposedActions || m.proposedActions,
                    }
                  : m
              )
            );
            setActiveTools([]);
            onConversationsUpdated?.(resolvedConvId);
            aiCoachApi.listConversations().then((r) => setConversations(r.data || [])).catch(() => {});
          } else if (ev.type === "error") {
            toast.error(ev.message || "AI error");
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId
                  ? { ...m, content: m.content || `Error: ${ev.message || "Request failed."}` }
                  : m
              )
            );
          }
        },
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        toast.error(err.message || "Failed to connect to AI Coach");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAiId && !m.content
              ? { ...m, content: `Could not reach AI Coach: ${err.message}` }
              : m
          )
        );
      }
    } finally {
      setStreaming(false);
      setActiveTools([]);
      abortRef.current = null;
    }
  };

  const handleActionDecision = async (messageId, action, decision) => {
    try {
      await aiCoachApi.confirmAction({
        message_id: typeof messageId === "number" ? messageId : undefined,
        action_id: action.id,
        type: action.type,
        payload: action.payload,
        decision,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                proposedActions: (m.proposedActions || []).map((a) =>
                  a.id === action.id ? { ...a, status: decision === "confirm" ? "confirmed" : "dismissed" } : a
                ),
              }
            : m
        )
      );

      toast.success(decision === "confirm" ? "Saved to Track Life!" : "Action dismissed");
    } catch (err) {
      toast.error(err.message || "Action failed");
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0B0F17] text-slate-100">
      {/* Compact Subheader for Conversation Switcher */}
      {compact && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800/80 bg-[#111827]/70 text-xs">
          <div className="relative">
            <button
              onClick={() => setShowConvPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors"
            >
              <History className="h-3.5 w-3.5 text-cyan-400" />
              <span className="max-w-[190px] truncate">
                {conversations.find((c) => c.id === conversationId)?.title || "Current Chat"}
              </span>
            </button>
            {showConvPicker && conversations.length > 0 && (
              <div className="absolute left-0 top-7 z-30 w-64 max-h-60 overflow-y-auto rounded-xl border border-slate-700 bg-[#111827] shadow-2xl p-1.5 space-y-1">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      onConversationChange?.(c.id);
                      setShowConvPicker(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs truncate transition-colors ${
                      c.id === conversationId
                        ? "bg-cyan-600/20 text-cyan-300"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            onClick={handleNewChat}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            <Plus className="h-3 w-3" />
            New Chat
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
            Loading conversation memory...
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="rounded-2xl border border-cyan-500/20 bg-cyan-950/20 p-4">
              <div className="flex items-center gap-2 text-cyan-300 font-semibold text-sm mb-1.5">
                <Sparkles className="h-4 w-4" />
                Track Life AI Engineer & Coach
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                I analyze your real sleep, work hours, prayers, habits, weekly goals, and Daily Insights using
                <strong> Hybrid RAG (pgvector + keyword search)</strong> and remember context across all your conversations.
              </p>
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Try asking
              </p>
              <div className="grid grid-cols-1 gap-2">
                {STARTER_PROMPTS.map((q) => (
                  <button
                    key={q}
                    onClick={() => handleSend(q)}
                    className="text-left rounded-xl border border-slate-800 bg-[#111827] hover:border-cyan-500/40 hover:bg-slate-900 px-3 py-2.5 text-xs text-slate-300 transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="h-7 w-7 rounded-full bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="h-3.5 w-3.5 text-cyan-400" />
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                  msg.role === "user"
                    ? "bg-cyan-600 text-white text-[13px]"
                    : "bg-[#111827] border border-slate-800/90"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                ) : (
                  <div className="space-y-2.5">
                    {msg.content ? (
                      <FormattedText text={msg.content} />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                        <span>Thinking with your Track Life data...</span>
                      </div>
                    )}

                    {/* Tool Badges */}
                    {msg.toolsUsed?.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-800/70">
                        {msg.toolsUsed.map((t, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-800/80 px-2 py-0.5 text-[10px] text-slate-400"
                          >
                            <Wrench className="h-2.5 w-2.5 text-cyan-400" />
                            {t.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* RAG Citations */}
                    {msg.citations?.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {msg.citations.slice(0, 4).map((c, i) => (
                          <span
                            key={i}
                            title={c.preview}
                            className="inline-flex items-center gap-1 rounded-full bg-indigo-950/60 border border-indigo-500/30 px-2 py-0.5 text-[10px] text-indigo-300"
                          >
                            <BookOpen className="h-2.5 w-2.5" />
                            {c.source_type}
                            {c.date ? ` • ${c.date}` : ""}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Confirmation-Gated Proposed Actions */}
                    {msg.proposedActions?.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {msg.proposedActions.map((act) => (
                          <div
                            key={act.id}
                            className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-2.5 text-xs space-y-2"
                          >
                            <p className="font-medium text-amber-200">{act.label}</p>
                            {act.status === "pending" ? (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleActionDecision(msg.id, act, "confirm")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
                                >
                                  <Check className="h-3 w-3" /> Confirm
                                </button>
                                <button
                                  onClick={() => handleActionDecision(msg.id, act, "dismiss")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-300 transition-colors"
                                >
                                  <X className="h-3 w-3" /> Dismiss
                                </button>
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-400 capitalize">
                                Status: {act.status}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {msg.role === "user" && (
                <div className="h-7 w-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="h-3.5 w-3.5 text-slate-300" />
                </div>
              )}
            </div>
          ))
        )}

        {/* Live Tool Progress Strip */}
        {activeTools.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pl-9">
            {activeTools.map((t, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-950/30 px-2.5 py-1 text-[11px] text-cyan-300"
              >
                {t.done ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {TOOL_LABELS[t.name] || t.name}
              </span>
            ))}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Input Area */}
      <div className="border-t border-slate-800/80 bg-[#111827]/80 p-3">
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask about your habits, sleep, prayers, or how to improve..."
            className="flex-1 resize-none rounded-xl border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            onClick={() => handleSend()}
            disabled={!input.trim() || streaming}
            className="h-9 w-9 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 flex items-center justify-center text-white transition-colors shrink-0"
            title="Send message"
          >
            {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
