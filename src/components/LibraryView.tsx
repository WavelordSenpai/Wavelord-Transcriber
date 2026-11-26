import { useMemo, useState } from 'react';
import { ArrowUpRight, Search, Trash2 } from 'lucide-react';
import type { TranscriptDocument } from '../types';
import { countWords } from '../utils/format';

interface LibraryViewProps {
  items: TranscriptDocument[];
  onOpen: (doc: TranscriptDocument) => void;
  onDelete: (id: string) => void;
}

export function LibraryView({ items, onOpen, onDelete }: LibraryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.rawText.toLowerCase().includes(q) ||
        (item.author || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-[#F8F4EA] tracking-tight">Transcript Library</h2>
          <p className="text-sm text-[#9C9689] mt-0.5">
            Saved transcripts, highlights, and AI summaries stored in your browser.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#8A8478] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved transcripts..."
            className="w-full bg-[#13131D] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#13131D] p-12 text-center">
          <p className="text-sm font-medium text-[#F3EFE6]">
            {items.length === 0 ? 'No saved transcripts yet' : 'No transcripts match your search'}
          </p>
          <p className="text-xs text-[#8A8478] mt-1">
            Transcribe a YouTube video, media file, or voice note to save it automatically here.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#13131D] divide-y divide-white/10 overflow-hidden">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <button
                  type="button"
                  onClick={() => onOpen(item)}
                  className="text-left text-sm font-semibold text-[#F8F4EA] hover:text-[#D4AF37] transition-colors truncate block max-w-full"
                >
                  {item.title}
                </button>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9C9689] tabular-nums">
                  <span className="capitalize">{item.platform.replace('-', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{countWords(item.rawText).toLocaleString()} words</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.highlights.length} highlights</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(item.updatedAt).toLocaleDateString()}</span>
                </div>
                <p className="text-xs text-[#8A8478] line-clamp-1">{item.rawText}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpen(item)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B1B29] border border-white/10 text-[#F3EFE6] hover:border-[#D4AF37]/60 transition-colors whitespace-nowrap"
                >
                  <span>Open</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`Delete ${item.title}`}
                  className="p-2 rounded-lg text-[#8A8478] hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
