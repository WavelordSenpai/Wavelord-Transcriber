import { GoogleGenAI } from '@google/genai';

function parseTimestampToSeconds(ts) {
  const parts = ts.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseTimestampedTranscript(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const segments = [];
  const lineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?:[-–—]\s*)?(.*)$/;

  for (const line of lines) {
    const match = line.match(lineRegex);
    if (match && match[2].trim()) {
      segments.push({ id: `seg-${segments.length + 1}`, start: parseTimestampToSeconds(match[1]), duration: 5, text: match[2].trim() });
    } else if (segments.length > 0) {
      segments[segments.length - 1].text += ` ${line}`;
    } else {
      segments.push({ id: `seg-${segments.length + 1}`, start: 0, duration: 5, text: line });
    }
  }
  return segments;
}

function parseMultipartSingleFile(bodyBuffer, contentType) {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const delimiter = Buffer.from(`--${boundary}`);
  const headerEndMarker = Buffer.from('\r\n\r\n');

  let pos = bodyBuffer.indexOf(delimiter);
  while (pos !== -1) {
    const partStart = pos + delimiter.length + 2;
    if (partStart >= bodyBuffer.length) break;
    const nextPos = bodyBuffer.indexOf(delimiter, partStart);
    if (nextPos === -1) break;

    const part = bodyBuffer.subarray(partStart, nextPos - 2);
    const headerEnd = part.indexOf(headerEndMarker);
    if (headerEnd !== -1) {
      const headersText = part.subarray(0, headerEnd).toString('utf8');
      if (/filename="/i.test(headersText)) {
        const nameMatch = headersText.match(/filename="([^"]+)"/i);
        const typeMatch = headersText.match(/Content-Type:\s*([^\r\n]+)/i);
        const data = part.subarray(headerEnd + 4);
        return {
          filename: nameMatch ? nameMatch[1] : 'audio.webm',
          mimeType: typeMatch ? typeMatch[1].trim() : 'audio/webm',
          buffer: data,
        };
      }
    }
    pos = nextPos;
  }
  return null;
}

export const handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '{}' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Use POST' }) };

  try {
    const contentType = String(event.headers?.['content-type'] || event.headers?.['Content-Type'] || '');
    let audioBuffer = null;
    let mimeType = 'audio/webm';
    let filename = 'Voice Note';

    if (contentType.includes('multipart/form-data')) {
      const rawBuf = event.isBase64Encoded
        ? Buffer.from(event.body || '', 'base64')
        : Buffer.from(event.body || '', 'latin1');
      const parsed = parseMultipartSingleFile(rawBuf, contentType);
      if (!parsed || parsed.buffer.length < 100) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'No audio or video file found in upload.' }) };
      }
      audioBuffer = parsed.buffer;
      mimeType = parsed.mimeType;
      filename = parsed.filename;
    } else {
      const body = JSON.parse(event.body || '{}');
      let audio = body.audio || body.data || body.file || '';
      if (!audio) return { statusCode: 400, headers, body: JSON.stringify({ error: 'No audio provided.' }) };
      if (typeof audio === 'string' && audio.includes(',')) {
        const mimeMatch = audio.split(',')[0].match(/data:([^;]+);/);
        if (mimeMatch) mimeType = mimeMatch[1];
        audio = audio.split(',')[1];
      }
      audioBuffer = Buffer.from(String(audio).replace(/\s/g, ''), 'base64');
      filename = body.filename || 'Voice Note';
    }

    if (!audioBuffer || audioBuffer.length < 100) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'Audio recording is too short or empty.' }) };
    }

    if (process.env.GEMINI_API_KEY) {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBuffer.toString('base64') } },
            { text: 'Transcribe this audio accurately. Format every natural sentence or speaker turn on its own line starting with a timestamp in [MM:SS] format, like "[00:00] Welcome...". Return only the timestamped transcript.' },
          ],
        },
      });
      const rawText = (response.text || '').trim();
      const segments = parseTimestampedTranscript(rawText);
      const text = segments.map((s) => s.text).join(' ');
      return { statusCode: 200, headers, body: JSON.stringify({ title: filename, source: 'gemini-3.5-transcribe', segments, text, transcript: text }) };
    }

    if (process.env.GROQ_API_KEY) {
      const formData = new FormData();
      formData.append('file', new Blob([audioBuffer], { type: mimeType }), filename);
      formData.append('model', 'whisper-large-v3');
      formData.append('response_format', 'verbose_json');

      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) return { statusCode: 500, headers, body: JSON.stringify({ error: data.error?.message || 'Groq Whisper failed' }) };

      const segments = Array.isArray(data.segments) && data.segments.length > 0
        ? data.segments.map((s, idx) => ({ id: `seg-${idx + 1}`, start: s.start || 0, duration: Math.max(1, (s.end || 0) - (s.start || 0)), text: (s.text || '').trim() })).filter((s) => s.text)
        : parseTimestampedTranscript(data.text || '');

      return { statusCode: 200, headers, body: JSON.stringify({ title: filename, source: 'groq-whisper-large-v3', segments, text: data.text, transcript: data.text }) };
    }

    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Neither GEMINI_API_KEY nor GROQ_API_KEY is configured in Netlify environment variables.' }) };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
