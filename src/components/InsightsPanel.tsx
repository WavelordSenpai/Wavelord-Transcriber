import { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  ListChecks,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  HighlightColor,
  NoteBlockType,
  TranscriptDocument,
} from '../types';
import { formatTime, HIGHLIGHT_STYLES } from '../utils/format';
import { apiUrl } from '../utils/api';
import { MarkdownView } from './MarkdownView';

interface InsightsPanelProps {
  doc: TranscriptDocument;
  onSeek: (seconds: number) => void;
  onUpdateDoc: (updater: (prev: TranscriptDocument) => TranscriptDocument) => void;
}

const PRESET_ACTIONS = [
  { id: 'summary', label: 'Executive Summary' },
  { id: 'takeaways', label: 'Key Takeaways' },
  { id: 'chapters', label: 'Chapters' },
  { id: 'study', label: 'Study Notes' },
] as const;

const HIGHLIGHT_COLORS: HighlightColor[] = ['gold', 'emerald', 'sky', 'rose'];

export function InsightsPanel({ doc, onSeek, onUpdateDoc }: InsightsPanelProps) {
  const [activeTab, setActiveTab] = useState<'insights' | 'highlights' | 'chat'>('insights');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  const runAIAction = async (action: string, label: string, promptOverride?: string) => {
    const sourceText =
      doc.segments.length > 0
        ? doc.segments.map((s) => `[${formatTime(s.start)}] ${s.text}`).join('\n')
        : doc.rawText;

    if (!sourceText.trim()) {
      setAiError('Load a transcript first before running AI analysis.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch(apiUrl('/api/ai'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          prompt: promptOverride,
          title: doc.title,
          transcript: sourceText,
          highlights: doc.highlights.map((h) => ({
            start: h.start,
            text: h.text,
            note: h.note,
          })),
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'AI generation failed');
      }
      onUpdateDoc((prev) => ({
        ...prev,
        aiSummary: data.answer,
        aiSummaryLabel: label,
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI generation failed');
    } finally {
      setAiLoading(false);
    }
  };

  const sendChat = async (questionText?: string) => {
    const question = (questionText ?? chatInput).trim();
    if (!question || chatLoading) return;

    const sourceText =
      doc.segments.length > 0
        ? doc.segments.map((s) => `[${formatTime(s.start)}] ${s.text}`).join('\n')
        : doc.rawText;

    const userMessage = {
      id: `msg-${Date.now()}`,
      role: 'user' as const,
      content: question,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...doc.chatHistory, userMessage];
    onUpdateDoc((prev) => ({
      ...prev,
      chatHistory: nextHistory,
      updatedAt: new Date().toISOString(),
    }));
    if (!questionText) setChatInput('');
    setChatLoading(true);
    setAiError(null);

    try {
      const res = await fetch(apiUrl('/api/ai'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'chat',
          prompt: question,
          title: doc.title,
          transcript: sourceText,
          highlights: doc.highlights.map((h) => ({
            start: h.start,
            text: h.text,
            note: h.note,
          })),
          history: doc.chatHistory.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'AI chat failed');
      }
      onUpdateDoc((prev) => ({
        ...prev,
        chatHistory: [
          ...prev.chatHistory,
          {
            id: `msg-${Date.now() + 1}`,
            role: 'assistant',
            content: data.answer || '',
            timestamp: new Date().toISOString(),
          },
        ],
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      onUpdateDoc((prev) => ({
        ...prev,
        chatHistory: [
          ...prev.chatHistory,
          {
            id: `msg-${Date.now() + 1}`,
            role: 'assistant',
            content: `Error: ${err instanceof Error ? err.message : 'Unable to reach AI'}`,
            timestamp: new Date().toISOString(),
          },
        ],
      }));
    } finally {
      setChatLoading(false);
    }
  };

  const addNoteBlock = (type: NoteBlockType) => {
    const defaults: Record<NoteBlockType, string> = {
      toggle: 'Section Toggle',
      heading: 'Section Heading',
      todo: 'Action item',
      text: '',
    };
    onUpdateDoc((prev) => ({
      ...prev,
      notes: [
        ...prev.notes,
        {
          id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type,
          content: defaults[type],
          body: type === 'toggle' ? '' : undefined,
          checked: type === 'todo' ? false : undefined,
          open: type === 'toggle' ? true : undefined,
        },
      ],
      updatedAt: new Date().toISOString(),
    }));
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#13131D] flex flex-col overflow-hidden">
      {/* Segmented Tab Bar */}
      <div className="p-3 border-b border-white/10 flex items-center gap-1 bg-[#101018]">
        <button
          type="button"
          onClick={() => setActiveTab('insights')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'insights'
              ? 'bg-[#D4AF37] text-[#0B0B10] font-semibold'
              : 'text-[#A8A295] hover:text-white hover:bg-white/5'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>AI Insights</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('highlights')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'highlights'
              ? 'bg-[#D4AF37] text-[#0B0B10] font-semibold'
              : 'text-[#A8A295] hover:text-white hover:bg-white/5'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Highlights ({doc.highlights.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'chat'
              ? 'bg-[#D4AF37] text-[#0B0B10] font-semibold'
              : 'text-[#A8A295] hover:text-white hover:bg-white/5'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Ask AI</span>
        </button>
      </div>

      {/* Tab 1: AI Insights */}
      {activeTab === 'insights' && (
        <div className="p-4 flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {PRESET_ACTIONS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={aiLoading}
                onClick={() => runAIAction(preset.id, preset.label)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#F3EFE6] hover:border-[#D4AF37]/60 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customPrompt.trim()) {
                runAIAction('custom', 'Custom AI Insight', customPrompt.trim());
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="Custom prompt (e.g. Turn this into a Twitter thread)..."
              className="flex-1 bg-[#0B0B10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={aiLoading || !customPrompt.trim()}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              Run
            </button>
          </form>

          {aiError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {aiError}
            </div>
          )}

          <div className="rounded-lg border border-white/10 bg-[#0B0B10] p-4 min-h-[300px] max-h-[480px] overflow-y-auto">
            {aiLoading ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-4 bg-white/10 rounded w-1/3" />
                <div className="h-3 bg-white/10 rounded w-full" />
                <div className="h-3 bg-white/10 rounded w-5/6" />
                <div className="h-3 bg-white/10 rounded w-4/5" />
              </div>
            ) : doc.aiSummary ? (
              <div>
                <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
                  <span className="text-xs font-semibold text-[#D4AF37]">
                    {doc.aiSummaryLabel || 'AI Summary'}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(doc.aiSummary || '')}
                    className="inline-flex items-center gap-1 text-xs text-[#9C9689] hover:text-white"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <MarkdownView content={doc.aiSummary} />
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
                <Sparkles className="w-6 h-6 text-[#D4AF37] mb-2.5" />
                <p className="text-sm font-medium text-[#F3EFE6]">Generate AI Insights</p>
                <p className="text-xs text-[#8A8478] mt-1 max-w-xs">
                  Choose Executive Summary, Key Takeaways, Chapters, or enter a custom prompt to distill this transcript.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Glasp Highlights & Notion-style Notes */}
      {activeTab === 'highlights' && (
        <div className="p-4 flex flex-col gap-5 max-h-[600px] overflow-y-auto">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold text-[#EAE4D7]">
                Saved Highlights
              </h3>
              <span className="text-xs text-[#8A8478]">Click color dots in transcript to highlight</span>
            </div>

            {doc.highlights.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/15 bg-[#0B0B10] p-4 text-center text-xs text-[#8A8478]">
                No highlights yet. Hover any line in the transcript and pick Gold, Emerald, Sky, or Rose.
              </div>
            ) : (
              <div className="space-y-2.5">
                {doc.highlights.map((h) => {
                  const style = HIGHLIGHT_STYLES[h.color];
                  return (
                    <div
                      key={h.id}
                      className={`rounded-lg border ${style.border} ${style.bg} p-3 space-y-2`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSeek(h.start)}
                          className="font-mono text-xs tabular-nums text-[#D4AF37] hover:underline"
                        >
                          {formatTime(h.start)}
                        </button>
                        <div className="flex items-center gap-1.5">
                          {HIGHLIGHT_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() =>
                                onUpdateDoc((prev) => ({
                                  ...prev,
                                  highlights: prev.highlights.map((item) =>
                                    item.id === h.id ? { ...item, color: c } : item
                                  ),
                                  updatedAt: new Date().toISOString(),
                                }))
                              }
                              aria-label={`Change color to ${c}`}
                              className={`w-2.5 h-2.5 rounded-full ${HIGHLIGHT_STYLES[c].dot} ${
                                h.color === c ? 'ring-2 ring-white/70' : 'opacity-50 hover:opacity-100'
                              }`}
                            />
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDoc((prev) => ({
                                ...prev,
                                highlights: prev.highlights.filter((item) => item.id !== h.id),
                                updatedAt: new Date().toISOString(),
                              }))
                            }
                            aria-label="Delete highlight"
                            className="p-1 text-[#9C9689] hover:text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-[#F3EFE6]">“{h.text}”</p>
                      <input
                        type="text"
                        value={h.note}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdateDoc((prev) => ({
                            ...prev,
                            highlights: prev.highlights.map((item) =>
                              item.id === h.id ? { ...item, note: val } : item
                            ),
                            updatedAt: new Date().toISOString(),
                          }));
                        }}
                        placeholder="Add personal note..."
                        className="w-full bg-[#0B0B10]/80 border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#EAE4D7] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Notion-style Scratchpad Blocks */}
          <div className="pt-3 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-semibold text-[#EAE4D7] inline-flex items-center gap-1.5">
                <ListChecks className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Scratchpad Notes</span>
              </h3>
              <div className="flex items-center gap-1.5">
                {(['toggle', 'todo', 'heading', 'text'] as NoteBlockType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addNoteBlock(t)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-white/10 bg-[#1B1B29] text-[#DDD7CA] hover:border-[#D4AF37]/50"
                  >
                    <Plus className="w-3 h-3" />
                    <span className="capitalize">{t}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {doc.notes.map((block) => (
                <div
                  key={block.id}
                  className="rounded-lg border border-white/10 bg-[#0B0B10] px-3 py-2 flex flex-col gap-1.5"
                >
                  <div className="flex items-center gap-2">
                    {block.type === 'toggle' && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDoc((prev) => ({
                            ...prev,
                            notes: prev.notes.map((n) =>
                              n.id === block.id ? { ...n, open: !n.open } : n
                            ),
                          }))
                        }
                        className="text-[#D4AF37] p-0.5"
                      >
                        {block.open ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    {block.type === 'todo' && (
                      <input
                        type="checkbox"
                        checked={!!block.checked}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          onUpdateDoc((prev) => ({
                            ...prev,
                            notes: prev.notes.map((n) =>
                              n.id === block.id ? { ...n, checked } : n
                            ),
                          }));
                        }}
                        className="w-4 h-4 accent-[#D4AF37]"
                      />
                    )}

                    <input
                      type="text"
                      value={block.content}
                      onChange={(e) => {
                        const content = e.target.value;
                        onUpdateDoc((prev) => ({
                          ...prev,
                          notes: prev.notes.map((n) =>
                            n.id === block.id ? { ...n, content } : n
                          ),
                        }));
                      }}
                      placeholder="Write a note..."
                      className={`flex-1 bg-transparent focus:outline-none ${
                        block.type === 'heading'
                          ? 'text-sm font-semibold text-[#F5D675]'
                          : block.type === 'todo' && block.checked
                            ? 'text-xs line-through text-[#7B756A]'
                            : 'text-xs text-[#EBE6DA]'
                      }`}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDoc((prev) => ({
                          ...prev,
                          notes: prev.notes.filter((n) => n.id !== block.id),
                        }))
                      }
                      aria-label="Delete block"
                      className="text-[#6E695E] hover:text-rose-300 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {block.type === 'toggle' && block.open && (
                    <textarea
                      value={block.body || ''}
                      onChange={(e) => {
                        const body = e.target.value;
                        onUpdateDoc((prev) => ({
                          ...prev,
                          notes: prev.notes.map((n) =>
                            n.id === block.id ? { ...n, body } : n
                          ),
                        }));
                      }}
                      rows={2}
                      placeholder="Details inside toggle..."
                      className="w-full bg-[#13131D] border border-white/10 rounded-md p-2 text-xs text-[#D6D0C4] focus:outline-none focus:border-[#D4AF37]"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Ask AI Chat */}
      {activeTab === 'chat' && (
        <div className="p-4 flex flex-col gap-3 h-[560px]">
          <div className="flex flex-wrap gap-1.5">
            {[
              'What is the core thesis?',
              'List tools or resources mentioned',
              'Explain this simply',
            ].map((q) => (
              <button
                key={q}
                type="button"
                disabled={chatLoading}
                onClick={() => sendChat(q)}
                className="px-2.5 py-1 rounded-md text-[11px] border border-white/10 bg-[#1B1B29] text-[#DDD7CA] hover:border-[#D4AF37]/50 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto rounded-lg border border-white/10 bg-[#0B0B10] p-3.5 space-y-3">
            {doc.chatHistory.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <MessageSquare className="w-6 h-6 text-[#D4AF37] mb-2" />
                <p className="text-sm font-medium text-[#F3EFE6]">Ask anything about this transcript</p>
                <p className="text-xs text-[#8A8478] mt-1 max-w-xs">
                  Questions are answered using the active transcript and your saved highlights.
                </p>
              </div>
            ) : (
              doc.chatHistory.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg p-3 text-xs ${
                    msg.role === 'user'
                      ? 'bg-[#1D1D2C] border border-[#D4AF37]/30 text-[#F8F4EA] ml-8'
                      : 'bg-[#13131D] border border-white/10 text-[#DDD7CA] mr-4'
                  }`}
                >
                  <div className="text-[11px] font-semibold text-[#D4AF37] mb-1">
                    {msg.role === 'user' ? 'You' : 'Wavelord AI'}
                  </div>
                  {msg.role === 'assistant' ? (
                    <MarkdownView content={msg.content} />
                  ) : (
                    <p className="leading-relaxed">{msg.content}</p>
                  )}
                </div>
              ))
            )}
            {chatLoading && (
              <div className="rounded-lg p-3 bg-[#13131D] border border-white/10 text-xs text-[#9C9689] mr-4">
                Thinking...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask a question about this video..."
              className="flex-1 bg-[#0B0B10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
