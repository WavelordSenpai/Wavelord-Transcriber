import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface NormalizedSegment {
  id: string;
  start: number;
  duration: number;
  text: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractYouTubeId(rawUrl: string): string | null {
  const cleanUrl = rawUrl.trim();
  const patterns = [
    /[?&]v=([A-Za-z0-9_-]{11})/,
    /youtu\.be\/([A-Za-z0-9_-]{11})/,
    /shorts\/([A-Za-z0-9_-]{11})/,
    /live\/([A-Za-z0-9_-]{11})/,
    /embed\/([A-Za-z0-9_-]{11})/,
    /\/v\/([A-Za-z0-9_-]{11})/,
    /watch\/([A-Za-z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = cleanUrl.match(p);
    if (m) return m[1];
  }
  if (/^[A-Za-z0-9_-]{11}$/.test(cleanUrl)) return cleanUrl;
  return null;
}

function parseTimestampToSeconds(ts: string): number {
  const parts = ts.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseTimestampedTranscript(rawText: string): NormalizedSegment[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: NormalizedSegment[] = [];
  const lineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?:[-–—]\s*)?(.*)$/;

  for (const line of lines) {
    const match = line.match(lineRegex);
    if (match && match[2].trim()) {
      const start = parseTimestampToSeconds(match[1]);
      segments.push({
        id: `seg-${segments.length + 1}`,
        start,
        duration: 0,
        text: match[2].trim(),
      });
    } else if (segments.length > 0) {
      segments[segments.length - 1].text += ` ${line}`;
    } else {
      segments.push({
        id: `seg-${segments.length + 1}`,
        start: 0,
        duration: 0,
        text: line,
      });
    }
  }

  for (let i = 0; i < segments.length; i++) {
    const next = segments[i + 1];
    if (next && next.start > segments[i].start) {
      segments[i].duration = next.start - segments[i].start;
    } else {
      segments[i].duration = 5;
    }
  }

  return segments;
}

function normalizeHostedTranscript(data: unknown): {
  segments: NormalizedSegment[];
  title?: string;
  language?: string;
} | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title : undefined;
  const language = typeof obj.language === 'string' ? obj.language : undefined;

  const candidateArrays = [
    obj.transcript,
    obj.segments,
    obj.transcript_segments,
    (obj.data as Record<string, unknown> | undefined)?.transcript,
    (obj.data as Record<string, unknown> | undefined)?.segments,
    Array.isArray(data) ? data : null,
  ];

  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      const segments: NormalizedSegment[] = [];
      for (const item of arr) {
        if (typeof item === 'string') {
          const text = decodeHtmlEntities(item);
          if (text) {
            segments.push({
              id: `seg-${segments.length + 1}`,
              start: segments.length * 5,
              duration: 5,
              text,
            });
          }
        } else if (item && typeof item === 'object') {
          const row = item as Record<string, unknown>;
          const rawText = typeof row.text === 'string' ? row.text : '';
          const text = decodeHtmlEntities(rawText);
          if (!text) continue;
          const start =
            typeof row.start === 'number'
              ? row.start
              : typeof row.offset === 'number'
                ? row.offset
                : Number(row.start) || 0;
          const duration =
            typeof row.duration === 'number'
              ? row.duration
              : typeof row.dur === 'number'
                ? row.dur
                : Number(row.duration) || 4;
          segments.push({
            id: `seg-${segments.length + 1}`,
            start,
            duration,
            text,
          });
        }
      }
      if (segments.length > 0) {
        return { segments, title, language };
      }
    }
  }

  const candidateStrings = [
    obj.transcript,
    obj.text,
    (obj.data as Record<string, unknown> | undefined)?.transcript,
    (obj.data as Record<string, unknown> | undefined)?.text,
  ];
  for (const str of candidateStrings) {
    if (typeof str === 'string' && str.trim().length > 20) {
      return {
        segments: parseTimestampedTranscript(decodeHtmlEntities(str)),
        title,
        language,
      };
    }
  }

  return null;
}

function parseYouTubeJson3(json: unknown): NormalizedSegment[] {
  if (!json || typeof json !== 'object') return [];
  const events = (json as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> }).events;
  if (!Array.isArray(events)) return [];

  const segments: NormalizedSegment[] = [];
  for (const ev of events) {
    const raw = (ev.segs || []).map((s) => s.utf8 || '').join('');
    const text = decodeHtmlEntities(raw);
    if (!text) continue;
    segments.push({
      id: `seg-${segments.length + 1}`,
      start: (ev.tStartMs || 0) / 1000,
      duration: (ev.dDurationMs || 4000) / 1000,
      text,
    });
  }
  return segments;
}

function parseYouTubeXml(xml: string): NormalizedSegment[] {
  const segments: NormalizedSegment[] = [];
  const regex = /<text[^>]*start="([\d.]+)"(?:[^>]*dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const start = Number(match[1]) || 0;
    const duration = Number(match[2]) || 4;
    const text = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ''));
    if (text) {
      segments.push({
        id: `seg-${segments.length + 1}`,
        start,
        duration,
        text,
      });
    }
  }
  return segments;
}

async function fetchYouTubeOEmbed(videoId: string): Promise<{
  title?: string;
  author?: string;
  thumbnailUrl?: string;
}> {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return {};
    const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
    return {
      title: data.title,
      author: data.author_name,
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  } catch {
    return {
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
}

async function extractYouTubeCaptions(videoId: string): Promise<{
  segments: NormalizedSegment[];
  title?: string;
  author?: string;
  thumbnailUrl?: string;
  language?: string;
  source: string;
} | null> {
  const fullUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const metaPromise = fetchYouTubeOEmbed(videoId);

  // 1. Hosted transcript APIs (work reliably from cloud IPs)
  const hostedEndpoints = [
    `https://api.freetranscriptapi.com/v1/transcript?video_url=${videoId}`,
    `https://api.freetranscriptapi.com/v1/transcript?video_url=${encodeURIComponent(fullUrl)}`,
    `https://fetchapi.tech/v1/transcript?url=${encodeURIComponent(fullUrl)}`,
  ];

  for (const endpoint of hostedEndpoints) {
    try {
      const res = await fetch(endpoint, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const parsed = normalizeHostedTranscript(json);
      if (parsed && parsed.segments.length > 0) {
        const meta = await metaPromise;
        return {
          segments: parsed.segments,
          title: parsed.title || meta.title,
          author: meta.author,
          thumbnailUrl: meta.thumbnailUrl,
          language: parsed.language || 'en',
          source: 'hosted-transcript-api',
        };
      }
    } catch {
      // Try next provider
    }
  }

  // 2. Direct YouTube watch HTML + captionTracks
  try {
    const htmlRes = await fetch(fullUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+678',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const match = html.match(/"captionTracks":(\[.*?\])/);
      if (match) {
        const tracks = JSON.parse(match[1]) as Array<{ baseUrl?: string; languageCode?: string }>;
        const preferred = tracks.find((t) => t.languageCode?.startsWith('en')) || tracks[0];
        if (preferred?.baseUrl) {
          const json3Res = await fetch(`${preferred.baseUrl}&fmt=json3`, {
            signal: AbortSignal.timeout(8000),
          });
          if (json3Res.ok) {
            const json3 = await json3Res.json().catch(() => null);
            const segments = parseYouTubeJson3(json3);
            if (segments.length > 0) {
              const meta = await metaPromise;
              return {
                segments,
                title: meta.title,
                author: meta.author,
                thumbnailUrl: meta.thumbnailUrl,
                language: preferred.languageCode || 'en',
                source: 'youtube-watch-captions',
              };
            }
          }
        }
      }
    }
  } catch {
    // Continue to timedtext fallback
  }

  // 3. Direct timedtext XML/JSON3 fallback
  const timedTextUrls = [
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&fmt=json3`,
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr&fmt=json3`,
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en`,
    `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr`,
  ];
  for (const url of timedTextUrls) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.trim()) continue;
      let segments: NormalizedSegment[] = [];
      if (text.trim().startsWith('{')) {
        segments = parseYouTubeJson3(JSON.parse(text));
      } else {
        segments = parseYouTubeXml(text);
      }
      if (segments.length > 0) {
        const meta = await metaPromise;
        return {
          segments,
          title: meta.title,
          author: meta.author,
          thumbnailUrl: meta.thumbnailUrl,
          language: 'en',
          source: 'youtube-timedtext',
        };
      }
    } catch {
      // Try next URL
    }
  }

  return null;
}

async function prepareAudioForTranscription(
  inputPath: string,
  mimeType: string,
  byteSize: number
): Promise<{ audioPath: string; audioMimeType: string; cleanupFiles: string[] }> {
  const isVideo = mimeType.startsWith('video/') || /\.(mp4|mov|mkv|avi|m4v|flv)$/i.test(inputPath);
  const needsTranscode = isVideo || byteSize > 6 * 1024 * 1024 || mimeType === 'audio/webm' || mimeType === 'video/webm';

  if (!needsTranscode && (mimeType === 'audio/mpeg' || mimeType === 'audio/mp3' || mimeType === 'audio/wav' || mimeType === 'audio/mp4' || mimeType === 'audio/ogg')) {
    return { audioPath: inputPath, audioMimeType: mimeType, cleanupFiles: [] };
  }

  const outPath = path.join(os.tmpdir(), `wavelord-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    '64k',
    outPath,
  ]);
  return {
    audioPath: outPath,
    audioMimeType: 'audio/mp3',
    cleanupFiles: [outPath],
  };
}

async function transcribeWithAI(
  audioPath: string,
  audioMimeType: string
): Promise<{ segments: NormalizedSegment[]; text: string; provider: string }> {
  const audioBuffer = await fs.promises.readFile(audioPath);

  const ai = getGeminiClient();
  if (ai) {
    const base64Audio = audioBuffer.toString('base64');
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: audioMimeType,
              data: base64Audio,
            },
          },
          {
            text: 'Transcribe this audio accurately. Format every natural sentence or speaker turn on its own line starting with a timestamp in [MM:SS] format, like "[00:00] Welcome everyone...". Do not include any preamble or commentary, only the timestamped transcript.',
          },
        ],
      },
    });

    const rawText = (response.text || '').trim();
    if (!rawText) {
      throw new Error('Gemini transcription returned empty text.');
    }
    const segments = parseTimestampedTranscript(rawText);
    const plainText = segments.map((s) => s.text).join(' ');
    return { segments, text: plainText, provider: 'gemini-3.5-transcribe' };
  }

  // Fallback to Groq Whisper if GEMINI_API_KEY is absent and GROQ_API_KEY is configured
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    const formData = new FormData();
    const blob = new Blob([audioBuffer], { type: audioMimeType });
    formData.append('file', blob, audioMimeType === 'audio/mp3' ? 'audio.mp3' : 'audio.webm');
    formData.append('model', 'whisper-large-v3');
    formData.append('response_format', 'verbose_json');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: formData,
    });
    const data = (await res.json()) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || 'Groq Whisper transcription failed');
    }
    const segments: NormalizedSegment[] = Array.isArray(data.segments) && data.segments.length > 0
      ? data.segments.map((s, idx) => ({
          id: `seg-${idx + 1}`,
          start: s.start || 0,
          duration: Math.max(1, (s.end || 0) - (s.start || 0)),
          text: (s.text || '').trim(),
        })).filter((s) => s.text.length > 0)
      : parseTimestampedTranscript(data.text || '');

    return {
      segments,
      text: (data.text || '').trim() || segments.map((s) => s.text).join(' '),
      provider: 'groq-whisper-large-v3',
    };
  }

  throw new Error('GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.');
}

async function generateAIInsights(params: {
  action: string;
  prompt?: string;
  transcript: string;
  title?: string;
  highlights?: Array<{ start: number; text: string; note?: string }>;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{ answer: string; model: string }> {
  const { action, prompt, transcript, title, highlights, history } = params;
  const trimmedTranscript = transcript.slice(0, 45000);
  const highlightContext =
    highlights && highlights.length > 0
      ? `\n\nUSER HIGHLIGHTS:\n${highlights
          .map((h) => `- [${Math.floor(h.start / 60)}:${String(Math.floor(h.start % 60)).padStart(2, '0')}] "${h.text}"${h.note ? ` (Note: ${h.note})` : ''}`)
          .join('\n')}`
      : '';

  const instructionMap: Record<string, string> = {
    summary:
      'Write a crisp executive summary of this transcript. Start with a 1-2 sentence TL;DR, followed by 5 high-signal bullet takeaways.',
    takeaways:
      'Extract the most actionable insights, mental models, tools/resources mentioned, and concrete next steps from this transcript.',
    chapters:
      'Organize this transcript into logical topic chapters with timestamps (if timestamps are present in the transcript) and a 1-sentence summary per chapter.',
    study:
      'Create concise study notes: Core Thesis, Key Definitions/Concepts, Notable Quotes, and 3 self-test review questions.',
    chat: prompt || 'Answer the user question accurately using only information supported by the transcript.',
    custom: prompt || 'Summarize this transcript clearly.',
  };

  const userTask = instructionMap[action] || prompt || instructionMap.summary;
  const historyBlock =
    history && history.length > 0
      ? `\n\nPREVIOUS CONVERSATION:\n${history.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')}`
      : '';

  const fullContent = `${title ? `VIDEO / SOURCE TITLE: ${title}\n` : ''}TASK:\n${userTask}${highlightContext}${historyBlock}\n\nTRANSCRIPT:\n${trimmedTranscript}`;

  const ai = getGeminiClient();
  if (ai) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: fullContent,
      config: {
        systemInstruction:
          'You are Wavelord AI, a precise video knowledge assistant similar to Glasp. Be structured, insightful, concise, and faithful to the transcript. Use clean Markdown headings and bullet points.',
      },
    });
    const answer = (response.text || '').trim();
    if (!answer) {
      throw new Error('Gemini returned an empty response.');
    }
    return { answer, model: 'gemini-4-hydrogen' };
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        messages: [
          {
            role: 'system',
            content:
              'You are Wavelord AI, a precise video knowledge assistant. Be structured, insightful, concise, and faithful to the transcript.',
          },
          { role: 'user', content: fullContent },
        ],
        max_tokens: 1200,
      }),
    });
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!res.ok || !data.choices?.[0]?.message?.content) {
      throw new Error(data.error?.message || 'Groq AI request failed');
    }
    return { answer: data.choices[0].message.content, model: 'openai/gpt-oss-120b' };
  }

  throw new Error('GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.');
}

async function startServer() {
  const app = express();
  const upload = multer({
    dest: os.tmpdir(),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  app.use(express.json({ limit: '50mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. YouTube & Direct Media URL Transcript Extraction
  const handleUrlTranscript = async (req: express.Request, res: express.Response) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Please paste a valid video or audio URL.' });
    }

    try {
      const videoId = extractYouTubeId(rawUrl);
      if (videoId) {
        const ytResult = await extractYouTubeCaptions(videoId);
        if (ytResult) {
          const text = ytResult.segments.map((s) => s.text).join(' ');
          return res.json({
            platform: 'youtube',
            videoId,
            url: `https://www.youtube.com/watch?v=${videoId}`,
            title: ytResult.title || `YouTube Video (${videoId})`,
            author: ytResult.author,
            thumbnailUrl: ytResult.thumbnailUrl,
            language: ytResult.language || 'en',
            source: ytResult.source,
            segments: ytResult.segments,
            text,
            captions: text,
          });
        }

        const meta = await fetchYouTubeOEmbed(videoId);
        return res.status(404).json({
          error: `No public captions were found for "${meta.title || videoId}". YouTube may have captions disabled or restricted on this video. Download the video/audio and upload it in Voice & Upload to transcribe any video with AI.`,
        });
      }

      // Check if it is a direct audio/video URL
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ error: 'Invalid URL format. Include https://...' });
      }

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return res.status(400).json({ error: 'Only HTTP and HTTPS URLs are supported.' });
      }

      const headRes = await fetch(rawUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(20000),
      });
      if (!headRes.ok) {
        return res.status(400).json({ error: `Could not fetch URL (HTTP ${headRes.status}).` });
      }

      const contentType = (headRes.headers.get('content-type') || '').toLowerCase();
      const isMedia =
        contentType.startsWith('audio/') ||
        contentType.startsWith('video/') ||
        /\.(mp3|mp4|wav|m4a|webm|ogg|mov|aac)(\?|$)/i.test(parsedUrl.pathname);

      if (!isMedia) {
        return res.status(400).json({
          error:
            'This webpage link is not a YouTube video or direct media file (.mp4/.mp3/.wav). For Vimeo, TikTok, or protected videos, download the video and upload it via Voice & Upload for full AI transcription.',
        });
      }

      const arrayBuf = await headRes.arrayBuffer();
      if (arrayBuf.byteLength > 40 * 1024 * 1024) {
        return res.status(413).json({
          error: 'Remote media file exceeds 40 MB limit. Please upload a local file instead.',
        });
      }

      const ext = path.extname(parsedUrl.pathname) || '.mp4';
      const tempInput = path.join(os.tmpdir(), `wavelord-url-${Date.now()}${ext}`);
      await fs.promises.writeFile(tempInput, Buffer.from(arrayBuf));

      const cleanupList = [tempInput];
      try {
        const prepared = await prepareAudioForTranscription(
          tempInput,
          contentType || 'video/mp4',
          arrayBuf.byteLength
        );
        cleanupList.push(...prepared.cleanupFiles);
        const result = await transcribeWithAI(prepared.audioPath, prepared.audioMimeType);
        return res.json({
          platform: 'media-url',
          url: rawUrl,
          title: decodeURIComponent(path.basename(parsedUrl.pathname) || 'Remote Media'),
          language: 'auto',
          source: result.provider,
          segments: result.segments,
          text: result.text,
        });
      } finally {
        await Promise.all(cleanupList.map((f) => fs.promises.unlink(f).catch(() => {})));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to transcribe URL';
      console.error('/api/transcript error:', err);
      return res.status(500).json({ error: message });
    }
  };

  app.post('/api/transcript', handleUrlTranscript);
  app.post('/.netlify/functions/transcriber-captions', handleUrlTranscript);

  // 2. Uploaded Audio/Video Files & Voice Notes
  const handleMediaTranscribe = async (req: express.Request, res: express.Response) => {
    const cleanupList: string[] = [];
    try {
      let inputPath = '';
      let mimeType = 'audio/webm';
      let byteSize = 0;
      let originalName = 'Voice Note';

      if (req.file) {
        inputPath = req.file.path;
        mimeType = req.file.mimetype || 'audio/mpeg';
        byteSize = req.file.size;
        originalName = req.file.originalname || 'Uploaded Media';
        cleanupList.push(inputPath);
      } else if (req.body && (req.body.audio || req.body.data || req.body.file)) {
        let rawAudio = String(req.body.audio || req.body.data || req.body.file);
        if (rawAudio.includes(',')) {
          const prefix = rawAudio.split(',')[0];
          const mimeMatch = prefix.match(/data:([^;]+);/);
          if (mimeMatch) mimeType = mimeMatch[1];
          rawAudio = rawAudio.split(',')[1];
        }
        rawAudio = rawAudio.replace(/\s/g, '');
        const buffer = Buffer.from(rawAudio, 'base64');
        if (buffer.length < 100) {
          return res.status(400).json({ error: 'Audio recording is too short or empty.' });
        }
        byteSize = buffer.length;
        originalName = req.body.filename || 'Voice Note';
        const ext = mimeType.includes('mp4') ? '.mp4' : mimeType.includes('wav') ? '.wav' : mimeType.includes('mp3') || mimeType.includes('mpeg') ? '.mp3' : '.webm';
        inputPath = path.join(os.tmpdir(), `wavelord-b64-${Date.now()}${ext}`);
        await fs.promises.writeFile(inputPath, buffer);
        cleanupList.push(inputPath);
      } else {
        return res.status(400).json({ error: 'No audio or video file provided.' });
      }

      const prepared = await prepareAudioForTranscription(inputPath, mimeType, byteSize);
      cleanupList.push(...prepared.cleanupFiles);

      const result = await transcribeWithAI(prepared.audioPath, prepared.audioMimeType);
      return res.json({
        title: originalName,
        source: result.provider,
        segments: result.segments,
        text: result.text,
        transcript: result.text,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Transcription failed';
      console.error('/api/transcribe error:', err);
      return res.status(500).json({ error: message });
    } finally {
      await Promise.all(cleanupList.map((f) => fs.promises.unlink(f).catch(() => {})));
    }
  };

  app.post('/api/transcribe', upload.single('file'), handleMediaTranscribe);
  app.post('/.netlify/functions/transcribe', upload.single('file'), handleMediaTranscribe);
  app.post('/.netlify/functions/transcriber', upload.single('file'), handleMediaTranscribe);

  // 3. AI Insights, Summaries, Chapters & Chat
  const handleAI = async (req: express.Request, res: express.Response) => {
    try {
      const { action = 'custom', prompt, transcript = '', title, highlights, history } = req.body || {};
      if (!transcript && !prompt) {
        return res.status(400).json({ error: 'Provide a transcript or question first.' });
      }

      const result = await generateAIInsights({
        action,
        prompt,
        transcript,
        title,
        highlights,
        history,
      });

      return res.json({
        answer: result.answer,
        reply: result.answer,
        text: result.answer,
        model: result.model,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI request failed';
      console.error('/api/ai error:', err);
      return res.status(500).json({ error: message });
    }
  };

  app.post('/api/ai', handleAI);
  app.post('/.netlify/functions/ai', handleAI);

  // Serve icon.png explicitly
  app.get('/icon.png', (_req, res) => {
    res.sendFile(path.join(__dirname, 'icon.png'));
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Wavelord Transcriber listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Wavelord Transcriber server:', err);
  process.exit(1);
});
