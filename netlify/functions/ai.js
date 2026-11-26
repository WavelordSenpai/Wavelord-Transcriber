import { GoogleGenAI } from '@google/genai';

export const handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body = JSON.parse(event.body || '{}');
    const { action = 'custom', prompt, transcript = '', title, highlights = [], history = [] } = body;

    if (!transcript && !prompt) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'Provide a transcript or question first.' }) };
    }

    const instructionMap = {
      summary: 'Write a crisp executive summary of this transcript. Start with a 1-2 sentence TL;DR, followed by 5 high-signal bullet takeaways.',
      takeaways: 'Extract the most actionable insights, mental models, tools/resources mentioned, and concrete next steps from this transcript.',
      chapters: 'Organize this transcript into logical topic chapters with timestamps (if timestamps are present) and a 1-sentence summary per chapter.',
      study: 'Create concise study notes: Core Thesis, Key Definitions/Concepts, Notable Quotes, and 3 self-test review questions.',
      chat: prompt || 'Answer the user question accurately using only information supported by the transcript.',
      custom: prompt || 'Summarize this transcript clearly.',
    };

    const highlightContext = highlights.length > 0
      ? `\n\nUSER HIGHLIGHTS:\n${highlights.map((h) => `- [${Math.floor(h.start / 60)}:${String(Math.floor(h.start % 60)).padStart(2, '0')}] "${h.text}"${h.note ? ` (Note: ${h.note})` : ''}`).join('\n')}`
      : '';

    const historyBlock = history.length > 0
      ? `\n\nPREVIOUS CONVERSATION:\n${history.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')}`
      : '';

    const userTask = instructionMap[action] || prompt || instructionMap.summary;
    const fullContent = `${title ? `VIDEO / SOURCE TITLE: ${title}\n` : ''}TASK:\n${userTask}${highlightContext}${historyBlock}\n\nTRANSCRIPT:\n${String(transcript).slice(0, 45000)}`;

    if (process.env.GEMINI_API_KEY) {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullContent,
        config: {
          systemInstruction: 'You are Wave Buddy / Wavelord AI, a precise video knowledge assistant. Be structured, insightful, concise, and faithful to the transcript.',
        },
      });
      const reply = (response.text || '').trim();
      return { statusCode: 200, headers, body: JSON.stringify({ answer: reply, reply, text: reply, model: 'gemini-4-hydrogen' }) };
    }

    if (process.env.GROQ_API_KEY) {
      const models = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
      for (const model of models) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: 'You are Wave Buddy, Wavelord Transcriber AI. Summarize clearly and give key points.' },
              { role: 'user', content: fullContent },
            ],
            max_tokens: 1000,
          }),
        });
        const data = await res.json();
        const reply = data.choices?.[0]?.message?.content;
        if (res.ok && reply) {
          return { statusCode: 200, headers, body: JSON.stringify({ answer: reply, reply, text: reply, model }) };
        }
      }
    }

    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Neither GEMINI_API_KEY nor GROQ_API_KEY is configured in Netlify environment variables.' }) };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
