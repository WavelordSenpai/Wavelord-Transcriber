function decodeHtmlEntities(input) {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractYouTubeId(rawUrl) {
  const cleanUrl = String(rawUrl || '').trim();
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

function normalizeHostedTranscript(data) {
  if (!data || typeof data !== 'object') return null;
  const title = typeof data.title === 'string' ? data.title : undefined;
  const language = typeof data.language === 'string' ? data.language : undefined;

  const candidateArrays = [
    data.transcript,
    data.segments,
    data.transcript_segments,
    data.data?.transcript,
    data.data?.segments,
    Array.isArray(data) ? data : null,
  ];

  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      const segments = [];
      for (const item of arr) {
        if (typeof item === 'string') {
          const text = decodeHtmlEntities(item);
          if (text) {
            segments.push({ id: `seg-${segments.length + 1}`, start: segments.length * 5, duration: 5, text });
          }
        } else if (item && typeof item === 'object') {
          const text = decodeHtmlEntities(item.text || '');
          if (!text) continue;
          const start = Number(item.start ?? item.offset ?? 0) || 0;
          const duration = Number(item.duration ?? item.dur ?? 4) || 4;
          segments.push({ id: `seg-${segments.length + 1}`, start, duration, text });
        }
      }
      if (segments.length > 0) return { segments, title, language };
    }
  }

  const candidateStrings = [data.transcript, data.text, data.data?.transcript, data.data?.text];
  for (const str of candidateStrings) {
    if (typeof str === 'string' && str.trim().length > 20) {
      const text = decodeHtmlEntities(str);
      return {
        segments: [{ id: 'seg-1', start: 0, duration: 5, text }],
        title,
        language,
      };
    }
  }
  return null;
}

function parseYouTubeJson3(json) {
  const events = json?.events;
  if (!Array.isArray(events)) return [];
  const segments = [];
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

function parseYouTubeXml(xml) {
  const segments = [];
  const regex = /<text[^>]*start="([\d.]+)"(?:[^>]*dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const text = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ''));
    if (text) {
      segments.push({
        id: `seg-${segments.length + 1}`,
        start: Number(match[1]) || 0,
        duration: Number(match[2]) || 4,
        text,
      });
    }
  }
  return segments;
}

async function fetchYouTubeOEmbed(videoId) {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const res = await fetch(url);
    if (!res.ok) return { thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` };
    const data = await res.json();
    return {
      title: data.title,
      author: data.author_name,
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  } catch {
    return { thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` };
  }
}

export const handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '{}' };

  try {
    const { url } = JSON.parse(event.body || '{}');
    if (!url) return { statusCode: 400, headers, body: JSON.stringify({ error: 'Please paste a video URL.' }) };

    const videoId = extractYouTubeId(url);
    if (!videoId) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({
          error: 'Could not extract a YouTube Video ID. On Netlify, upload video/audio files via Voice & Upload for non-YouTube sources.',
        }),
      };
    }

    const fullUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const metaPromise = fetchYouTubeOEmbed(videoId);

    const hosted = [
      `https://api.freetranscriptapi.com/v1/transcript?video_url=${videoId}`,
      `https://api.freetranscriptapi.com/v1/transcript?video_url=${encodeURIComponent(fullUrl)}`,
      `https://fetchapi.tech/v1/transcript?url=${encodeURIComponent(fullUrl)}`,
    ];

    for (const endpoint of hosted) {
      try {
        const res = await fetch(endpoint, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!res.ok) continue;
        const json = await res.json().catch(() => null);
        const parsed = normalizeHostedTranscript(json);
        if (parsed && parsed.segments.length > 0) {
          const meta = await metaPromise;
          const text = parsed.segments.map((s) => s.text).join(' ');
          return {
            statusCode: 200,
            headers,
            body: JSON.stringify({
              platform: 'youtube',
              videoId,
              url: fullUrl,
              title: parsed.title || meta.title || `YouTube Video (${videoId})`,
              author: meta.author,
              thumbnailUrl: meta.thumbnailUrl,
              language: parsed.language || 'en',
              source: 'hosted-transcript-api',
              segments: parsed.segments,
              text,
              captions: text,
            }),
          };
        }
      } catch {
        // continue
      }
    }

    const timedTextUrls = [
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&fmt=json3`,
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr&fmt=json3`,
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en`,
    ];
    for (const u of timedTextUrls) {
      try {
        const res = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!res.ok) continue;
        const raw = await res.text();
        if (!raw.trim()) continue;
        const segments = raw.trim().startsWith('{') ? parseYouTubeJson3(JSON.parse(raw)) : parseYouTubeXml(raw);
        if (segments.length > 0) {
          const meta = await metaPromise;
          const text = segments.map((s) => s.text).join(' ');
          return {
            statusCode: 200,
            headers,
            body: JSON.stringify({
              platform: 'youtube',
              videoId,
              url: fullUrl,
              title: meta.title || `YouTube Video (${videoId})`,
              author: meta.author,
              thumbnailUrl: meta.thumbnailUrl,
              language: 'en',
              source: 'youtube-timedtext',
              segments,
              text,
              captions: text,
            }),
          };
        }
      } catch {
        // continue
      }
    }

    const meta = await metaPromise;
    return {
      statusCode: 404,
      headers,
      body: JSON.stringify({
        error: `No public captions were found for "${meta.title || videoId}". Try uploading the video or audio in Voice & Upload.`,
      }),
    };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
