export type HighlightColor = 'gold' | 'emerald' | 'sky' | 'rose';

export interface TranscriptSegment {
  id: string;
  start: number; // seconds
  duration: number;
  text: string;
}

export interface HighlightItem {
  id: string;
  segmentId?: string;
  start: number;
  text: string;
  note: string;
  color: HighlightColor;
  createdAt: string;
}

export type NoteBlockType = 'toggle' | 'heading' | 'todo' | 'text';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  content: string;
  body?: string;
  checked?: boolean;
  open?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export type SourcePlatform = 'youtube' | 'media-url' | 'upload' | 'voice-note';

export interface TranscriptDocument {
  id: string;
  title: string;
  author?: string;
  url?: string;
  videoId?: string;
  thumbnailUrl?: string;
  platform: SourcePlatform;
  language?: string;
  extractionSource?: string;
  segments: TranscriptSegment[];
  rawText: string;
  highlights: HighlightItem[];
  notes: NoteBlock[];
  aiSummary?: string;
  aiSummaryLabel?: string;
  chatHistory: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}
