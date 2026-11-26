import type { HighlightColor, TranscriptDocument, TranscriptSegment } from '../types';

export function formatTime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSrtTime(totalSeconds: number): string {
  const msTotal = Math.max(0, Math.round(totalSeconds * 1000));
  const hrs = Math.floor(msTotal / 3600000);
  const mins = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function exportSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, i) => {
      const start = formatSrtTime(seg.start);
      const end = formatSrtTime(seg.start + Math.max(1, seg.duration || 4));
      return `${i + 1}\n${start} --> ${end}\n${seg.text}\n`;
    })
    .join('\n');
}

export function exportMarkdown(doc: TranscriptDocument): string {
  const lines: string[] = [];
  lines.push(`# ${doc.title}`);
  if (doc.author) lines.push(`Author: ${doc.author}`);
  if (doc.url) lines.push(`Source: ${doc.url}`);
  lines.push(`Saved: ${new Date(doc.updatedAt).toLocaleString()}`);
  lines.push('');

  if (doc.aiSummary) {
    lines.push(`## ${doc.aiSummaryLabel || 'AI Summary'}`);
    lines.push(doc.aiSummary);
    lines.push('');
  }

  if (doc.highlights.length > 0) {
    lines.push('## Highlights');
    for (const h of doc.highlights) {
      const ts = formatTime(h.start);
      const tsLink = doc.videoId
        ? `[${ts}](https://www.youtube.com/watch?v=${doc.videoId}&t=${Math.floor(h.start)}s)`
        : `[${ts}]`;
      lines.push(`- ${tsLink} (${h.color}): "${h.text}"`);
      if (h.note.trim()) {
        lines.push(`  - Note: ${h.note.trim()}`);
      }
    }
    lines.push('');
  }

  if (doc.notes.length > 0) {
    lines.push('## Notes');
    for (const n of doc.notes) {
      if (n.type === 'heading') {
        lines.push(`### ${n.content}`);
      } else if (n.type === 'todo') {
        lines.push(`- [${n.checked ? 'x' : ' '}] ${n.content}`);
      } else if (n.type === 'toggle') {
        lines.push(`- **${n.content}**`);
        if (n.body?.trim()) lines.push(`  ${n.body.trim()}`);
      } else if (n.content.trim()) {
        lines.push(n.content);
      }
    }
    lines.push('');
  }

  lines.push('## Full Transcript');
  if (doc.segments.length > 0) {
    for (const s of doc.segments) {
      lines.push(`[${formatTime(s.start)}] ${s.text}`);
    }
  } else {
    lines.push(doc.rawText);
  }

  return lines.join('\n');
}

export const HIGHLIGHT_STYLES: Record<
  HighlightColor,
  { label: string; dot: string; bg: string; border: string; text: string }
> = {
  gold: {
    label: 'Gold',
    dot: 'bg-[#D4AF37]',
    bg: 'bg-[#D4AF37]/12',
    border: 'border-[#D4AF37]/40',
    text: 'text-[#F5D675]',
  },
  emerald: {
    label: 'Emerald',
    dot: 'bg-emerald-400',
    bg: 'bg-emerald-500/12',
    border: 'border-emerald-400/40',
    text: 'text-emerald-300',
  },
  sky: {
    label: 'Sky',
    dot: 'bg-sky-400',
    bg: 'bg-sky-500/12',
    border: 'border-sky-400/40',
    text: 'text-sky-300',
  },
  rose: {
    label: 'Rose',
    dot: 'bg-rose-400',
    bg: 'bg-rose-500/12',
    border: 'border-rose-400/40',
    text: 'text-rose-300',
  },
};
