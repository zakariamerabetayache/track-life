"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sparkles, X, Maximize2 } from "lucide-react";
import AiChatPanel from "@/features/aiCoach/components/AiChatPanel";

export default function AiCoachDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState(null);

  // Avoid duplicate widget on the dedicated /ai_coach workspace
  if (pathname === "/ai_coach") return null;

  return (
    <>
      {/* Floating Trigger Button */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-50 h-12 px-4 rounded-full bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-xl shadow-cyan-950/50 flex items-center gap-2 text-xs font-semibold transition-all active:scale-95"
          title="Open Track Life AI Coach"
        >
          <Sparkles className="h-4 w-4" />
          <span>AI Coach</span>
        </button>
      )}

      {/* Slide-Over Drawer */}
      {open && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[420px] h-[min(82vh,640px)] rounded-2xl border border-slate-700/80 bg-[#0B0F17] shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#111827]">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-full bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">Track Life AI Coach</h3>
                <p className="text-[10px] text-emerald-400">Hybrid RAG + Memory Active</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Link
                href="/ai_coach"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title="Open Full AI Coach Studio"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Link>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0">
            <AiChatPanel
              compact
              conversationId={conversationId}
              onConversationChange={setConversationId}
            />
          </div>
        </div>
      )}
    </>
  );
}
