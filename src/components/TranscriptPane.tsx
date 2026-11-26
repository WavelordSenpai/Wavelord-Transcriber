import { useMemo, useState } from 'react';
import { Check, Copy, Download, Highlighter, Search } from 'lucide-react';
import type { HighlightColor, HighlightItem, TranscriptDocument, TranscriptSegment } from '../types';
import {
  countWords,
  exportMarkdown,
  exportSrt,
  formatTime,
  HIGHLIGHT_STYLES,
} from '../utils/format';

interface TranscriptPaneProps {
  doc: TranscriptDocument;
  onSeek: (seconds: number) => void;
  onAddHighlight: (segment: TranscriptSegment, color: HighlightColor) => void;
  onRemoveHighlight: (highlightId: string) => void;
  onUpdateRawText: (text: string) => void;
}

const COLORS: HighlightColor[] = ['gold', 'emerald', 'sky', 'rose'];

export function TranscriptPane({
  doc,
  onSeek,
  onAddHighlight,
  onRemoveHighlight,
  onUpdateRawText,
}: TranscriptPaneProps) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'timestamps' | 'editor'>('timestamps');
  const [copied, setCopied] = useState(false);

  const highlightBySegment = useMemo(() => {
    const map = new Map<string, HighlightItem>();
    for (const h of doc.highlights) {
      if (h.segmentId) map.set(h.segmentId, h);
    }
    return map;
  }, [doc.highlights]);

  const filteredSegments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return doc.segments;
    return doc.segments.filter((s) => s.text.toLowerCase().includes(q));
  }, [doc.segments, search]);

  const wordCount = useMemo(() => countWords(doc.rawText), [doc.rawText]);

  const handleCopy = async () => {
    const textToCopy =
      viewMode === 'timestamps' && doc.segments.length > 0
        ? doc.segments.map((s) => `[${formatTime(s.start)}] ${s.text}`).join('\n')
        : doc.rawText;
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const downloadFile = (content: string, filename: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'wavelord-transcript';

  return (
    <div className="rounded-xl border border-white/10 bg-[#13131D] flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="p-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0B10] border border-white/10">
          <button
            type="button"
            onClick={() => setViewMode('timestamps')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'timestamps'
                ? 'bg-[#D4AF37] text-[#0B0B10] font-semibold'
                : 'text-[#A8A295] hover:text-white'
            }`}
          >
            Timestamped
          </button>
          <button
            type="button"
            onClick={() => setViewMode('editor')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'editor'
                ? 'bg-[#D4AF37] text-[#0B0B10] font-semibold'
                : 'text-[#A8A295] hover:text-white'
            }`}
          >
            Plain Editor
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadFile(exportMarkdown(doc), `${slug}.md`, 'text/markdown')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Markdown</span>
          </button>
          {doc.segments.length > 0 && (
            <button
              type="button"
              onClick={() => downloadFile(exportSrt(doc.segments), `${slug}.srt`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SRT</span>
            </button>
          )}
        </div>
      </div>

      {/* Search + word count */}
      {viewMode === 'timestamps' && (
        <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#101018]">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#8A8478] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search transcript..."
              className="w-full bg-[#0B0B10] border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <span className="text-xs text-[#9C9689] font-mono tabular-nums whitespace-nowrap shrink-0">
            {wordCount.toLocaleString()} words · {doc.highlights.length} highlights
          </span>
        </div>
      )}

      {/* Body */}
      {viewMode === 'timestamps' ? (
        <div className="max-h-[540px] overflow-y-auto divide-y divide-white/5">
          {filteredSegments.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#8A8478]">
              {search ? 'No transcript lines match your search.' : 'No timestamped segments available.'}
            </div>
          ) : (
            filteredSegments.map((seg) => {
              const existing = highlightBySegment.get(seg.id);
              const style = existing ? HIGHLIGHT_STYLES[existing.color] : null;
              return (
                <div
                  key={seg.id}
                  className={`group px-4 py-3 flex items-start gap-3 transition-colors ${
                    style ? `${style.bg}` : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSeek(seg.start)}
                    title="Jump to timestamp"
                    className="font-mono text-xs tabular-nums text-[#D4AF37] hover:text-[#FFE999] bg-[#0B0B10] border border-white/10 hover:border-[#D4AF37]/50 rounded-md px-2 py-1 mt-0.5 shrink-0 transition-colors"
                  >
                    {formatTime(seg.start)}
                  </button>

                  <p className="flex-1 text-sm leading-relaxed text-[#EBE6DA]">{seg.text}</p>

                  <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 pt-0.5">
                    {existing ? (
                      <button
                        type="button"
                        onClick={() => onRemoveHighlight(existing.id)}
                        title="Remove highlight"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[#0B0B10] border border-white/10 text-[#C8C2B6] hover:text-white"
                      >
                        <Highlighter className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    ) : (
                      COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => onAddHighlight(seg, c)}
                          title={`Highlight ${HIGHLIGHT_STYLES[c].label}`}
                          className="p-1.5 rounded-md hover:bg-white/10 transition-colors"
                          aria-label={`Highlight ${c}`}
                        >
                          <span className={`block w-2.5 h-2.5 rounded-full ${HIGHLIGHT_STYLES[c].dot}`} />
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="p-3.5">
          <textarea
            value={doc.rawText}
            onChange={(e) => onUpdateRawText(e.target.value)}
            placeholder="Transcript text appears here..."
            className="w-full min-h-[420px] bg-[#0B0B10] border border-white/10 rounded-lg p-3.5 text-sm leading-relaxed text-[#EBE6DA] focus:outline-none focus:border-[#D4AF37] resize-y"
          />
          <div className="mt-2 flex justify-between items-center text-xs text-[#9C9689] font-mono tabular-nums">
            <span>Editable plain text mode</span>
            <span>{wordCount.toLocaleString()} words</span>
          </div>
        </div>
      )}
    </div>
  );
}
