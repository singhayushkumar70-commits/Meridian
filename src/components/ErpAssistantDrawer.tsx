import React, { useState, useRef, useEffect } from 'react';
import { Bot, Send, X, ArrowUpRight, RotateCcw, AlertCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { TCODE_REGISTRY, type ModuleId, type TCodeEntry } from '../lib/tcodeRegistry';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  error?: boolean;
}

function extractTCodes(text: string): TCodeEntry[] {
  const upper = text.toUpperCase();
  const matched: TCodeEntry[] = [];
  const seen = new Set<string>();
  for (const entry of TCODE_REGISTRY) {
    if (entry.tcode === 'HOME') continue;
    const escaped = entry.tcode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^A-Z0-9-])${escaped}([^A-Z0-9-]|$)`);
    if (regex.test(upper) && !seen.has(entry.tcode)) {
      seen.add(entry.tcode);
      matched.push(entry);
    }
  }
  return matched.slice(0, 5);
}

export function ErpAssistantDrawer({
  open,
  onClose,
  activeModule,
  activeSubTab,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  activeModule: ModuleId;
  activeSubTab: string;
  onNavigate: (module: ModuleId, subTab?: string) => void;
}) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  if (!open) return null;

  const isAdmin = user?.role === 'ADMIN';
  const starterPrompts = isAdmin
    ? [
        'Which PRs, POs, or blocked invoices need attention right now?',
        'How do I configure SNRO number ranges and SU01 user roles?',
        'Explain the GR/IR clearing account posting flow from MIGO to F-53.',
        'Why would a procurement user get blocked on MIGO 101 or MIRO?',
      ]
    : [
        'Walk me through the complete PR -> PO -> GR -> Invoice -> Payment cycle.',
        'Why is an invoice getting blocked in MIRO and how do we resolve it?',
        'Which open POs are currently awaiting Goods Receipt (MIGO 101)?',
        'How does Moving Average Price (V) update during Goods Receipt?',
      ];

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextHistory = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory,
          currentModule: activeModule,
          currentSubTab: activeSubTab,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: res.reply,
        },
      ]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to reach ERP AI Assistant.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'model',
          text: errMsg,
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/35" onClick={onClose} />

      <section
        aria-label="Meridian S/4 AI Guide"
        className="relative z-10 w-full max-w-md bg-white border-l border-slate-200 shadow-xl flex flex-col h-full"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bot className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">Meridian S/4 AI Guide</h2>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                {user?.role} · {activeModule}/{activeSubTab}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                title="Clear conversation"
                className="p-1.5 text-slate-300 hover:text-white rounded hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI assistant"
              className="p-1.5 text-slate-300 hover:text-white rounded hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Chat Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f8fafc]">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-md p-3.5 text-xs text-slate-700 leading-relaxed">
                <div className="font-semibold text-slate-900 mb-1">
                  Business &amp; Procurement Assistant ({user?.role})
                </div>
                Ask about P2P accounting, 3-way matching, inventory valuation, role permissions, or live bottlenecks like blocked invoices and pending approvals.
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Suggested Questions
                </div>
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="w-full text-left px-3 py-2 text-xs bg-white border border-slate-200 rounded hover:border-[#0070F2] hover:bg-sky-50/40 text-slate-800 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const tcodes = msg.role === 'model' && !msg.error ? extractTCodes(msg.text) : [];
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-md px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#0070F2] text-white'
                        : msg.error
                        ? 'bg-red-50 border border-red-200 text-red-800'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    {msg.error && (
                      <div className="flex items-center gap-1.5 font-semibold mb-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Assistant Request Failed
                      </div>
                    )}
                    {msg.text}
                  </div>

                  {tcodes.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[92%]">
                      {tcodes.map((tc) => (
                        <button
                          key={tc.tcode}
                          type="button"
                          onClick={() => {
                            onNavigate(tc.module, tc.subTab);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-medium bg-white border border-slate-300 text-[#0070F2] rounded hover:bg-sky-50"
                        >
                          Open /{tc.tcode}
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-start">
              <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 text-xs text-slate-500">
                Checking live ERP state &amp; generating guidance...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder="Ask about POs, GR/IR, blocked invoices, or ERP setup..."
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20 focus:border-[#0070F2]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0070F2] rounded hover:bg-[#005CC8] disabled:opacity-40 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
