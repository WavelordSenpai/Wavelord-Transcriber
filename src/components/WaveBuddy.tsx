import { useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  Home,
  LogOut,
  MessageSquare,
  Mic,
  Minimize2,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { TranscriptDocument, TranscriptSegment } from '../types';
import { apiUrl, isNativeAndroid, nativeBridge, speakAloud } from '../utils/api';
import { formatTime } from '../utils/format';

interface WaveBuddyProps {
  isMini: boolean;
  activeDoc: TranscriptDocument | null;
  onEnterMini: () => void;
  onExitMini: () => void;
  onLeaveApp: () => void;
  onOpenPermissions: () => void;
  onTranscribed: (doc: TranscriptDocument, mediaUrl: string, mimeType: string) => void;
}

interface BuddyLogEntry {
  id: string;
  role: 'system' | 'user' | 'buddy';
  text: string;
}

export function WaveBuddy({
  isMini,
  activeDoc,
  onEnterMini,
  onExitMini,
  onLeaveApp,
  onOpenPermissions,
  onTranscribed,
}: WaveBuddyProps) {
  const [hidden, setHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);

  const [isRecording, setIsRecording] = useState(false);
  const [recordTarget, setRecordTarget] = useState<'transcribe' | 'talk'>('transcribe');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string>('');
  const [chatInput, setChatInput] = useState('');
  const [chatLogs, setChatLogs] = useState<BuddyLogEntry[]>([
    {
      id: 'welcome',
      role: 'buddy',
      text: 'Hi, I am Wave Buddy. Tap the mic to speak to AI, transcribe a voice note, or collapse the app.',
    },
  ]);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragState = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const orbRef = useRef<HTMLDivElement | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Sync Android overlay window size when menu or chat opens/closes
  useEffect(() => {
    if (!isNativeAndroid()) return;
    if (chatOpen) {
      nativeBridge.setMiniChatOpen(true);
      nativeBridge.setChatOpen(true);
      nativeBridge.setWindowSize(340, 470);
    } else if (menuOpen) {
      nativeBridge.setMiniChatOpen(false);
      nativeBridge.setChatOpen(false);
      nativeBridge.setWindowSize(240, 360);
    } else if (isMini) {
      nativeBridge.setMiniChatOpen(false);
      nativeBridge.setChatOpen(false);
      nativeBridge.setWindowSize(190, 220);
    }
  }, [chatOpen, menuOpen, isMini]);

  const appendLog = (role: BuddyLogEntry['role'], text: string) => {
    setChatLogs((prev) => [...prev, { id: `b-${Date.now()}-${Math.random()}`, role, text }]);
  };

  const askBuddyAI = async (question: string) => {
    const cleanQ = question.trim() || 'Summarize what we have so far.';
    appendLog('user', cleanQ);
    setBusy(true);
    setStatusText('Thinking...');

    try {
      const transcriptContext = activeDoc
        ? (activeDoc.segments.length > 0
            ? activeDoc.segments.map((s) => `[${formatTime(s.start)}] ${s.text}`).join('\n')
            : activeDoc.rawText)
        : '';

      const res = await fetch(apiUrl('/api/ai'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'chat',
          prompt: transcriptContext
            ? cleanQ
            : `No video transcript is loaded yet. Respond conversationally as Wave Buddy: ${cleanQ}`,
          title: activeDoc?.title,
          transcript: transcriptContext || 'General voice conversation with Wave Buddy.',
        }),
      });
      const data = (await res.json()) as { answer?: string; reply?: string; error?: string };
      const reply = data.answer || data.reply;
      if (!res.ok || !reply) {
        throw new Error(data.error || 'AI request failed');
      }
      appendLog('buddy', reply);
      setStatusText('Replied');
      if (voiceReplyEnabled) {
        speakAloud(reply);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed';
      appendLog('system', `Error: ${msg}`);
      setStatusText(msg.slice(0, 48));
    } finally {
      setBusy(false);
    }
  };

  const sendRecordedAudio = async (blob: Blob, mode: 'transcribe' | 'talk') => {
    setBusy(true);
    setStatusText(mode === 'talk' ? 'Hearing you...' : 'Transcribing voice...');
    const objectUrl = URL.createObjectURL(blob);

    try {
      const formData = new FormData();
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const filename = `Wave Buddy (${stamp}).webm`;
      formData.append('file', blob, filename);

      const res = await fetch(apiUrl('/api/transcribe'), {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        title?: string;
        source?: string;
        segments?: TranscriptSegment[];
        text?: string;
        error?: string;
      };
      if (!res.ok || !data.text) {
        throw new Error(data.error || 'Voice transcription failed');
      }

      if (mode === 'talk') {
        URL.revokeObjectURL(objectUrl);
        await askBuddyAI(data.text);
        return;
      }

      const now = new Date().toISOString();
      const doc: TranscriptDocument = {
        id: `doc-${Date.now()}`,
        title: `Voice Note (${stamp})`,
        platform: 'voice-note',
        extractionSource: data.source || 'gemini-3.5-transcribe',
        segments:
          data.segments && data.segments.length > 0
            ? data.segments
            : [{ id: 'seg-1', start: 0, duration: 5, text: data.text }],
        rawText: data.text,
        highlights: [],
        notes: [
          {
            id: 'note-1',
            type: 'toggle',
            content: 'Voice Note Summary',
            body: '',
            open: true,
          },
        ],
        chatHistory: [],
        createdAt: now,
        updatedAt: now,
      };

      onTranscribed(doc, objectUrl, blob.type || 'audio/webm');
      appendLog('buddy', `Transcribed: "${data.text.slice(0, 140)}${data.text.length > 140 ? '...' : ''}"`);
      setStatusText('Voice note saved');
      if (voiceReplyEnabled) {
        speakAloud('Voice note transcribed and saved.');
      }
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      const msg = err instanceof Error ? err.message : 'Voice processing failed';
      appendLog('system', `Error: ${msg}`);
      setStatusText(msg.slice(0, 48));
    } finally {
      setBusy(false);
    }
  };

  const toggleVoiceCapture = async (mode: 'transcribe' | 'talk') => {
    if (busy) return;

    if (isRecording) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      recorderRef.current?.stop();
      return;
    }

    if (nativeBridge.hasMicPermission() === false) {
      nativeBridge.requestMicPermission();
      setStatusText('Allow Microphone permission');
      onOpenPermissions();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (blob.size < 200) {
          setStatusText('Recording too short');
          return;
        }
        sendRecordedAudio(blob, mode);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecordTarget(mode);
      setElapsedSeconds(0);
      setIsRecording(true);
      setMenuOpen(false);
      setStatusText(mode === 'talk' ? 'Listening to you...' : 'Recording voice note...');
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone blocked';
      setStatusText(msg.slice(0, 48));
      onOpenPermissions();
    }
  };

  // Dragging handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = orbRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragState.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
    el.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      dragState.current.moved = true;
    }
    if (!dragState.current.moved) return;

    const maxX = Math.max(8, window.innerWidth - 88);
    const maxY = Math.max(8, window.innerHeight - 104);
    const nextX = Math.min(maxX, Math.max(8, dragState.current.origX + dx));
    const nextY = Math.min(maxY, Math.max(8, dragState.current.origY + dy));
    setPos({ x: nextX, y: nextY });
  };

  const handlePointerUp = () => {
    if (!dragState.current.active) return;
    const wasMoved = dragState.current.moved;
    dragState.current.active = false;
    if (!wasMoved) {
      setMenuOpen((prev) => !prev);
    }
  };

  if (hidden && !isMini) {
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 px-3 py-2 rounded-full bg-[#13131D] border border-[#D4AF37]/50 text-xs font-medium text-[#F5D675] shadow-lg hover:border-[#D4AF37] transition-colors"
      >
        <img
          src="./assets/aistudio/icon_49b43d07.png"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = './icon.png';
          }}
          alt="Wave Buddy"
          className="w-5 h-5 rounded-full object-cover"
        />
        <span>Show Wave Buddy</span>
      </button>
    );
  }

  const orbStyle: React.CSSProperties = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px` }
    : { right: '18px', bottom: '18px' };

  return (
    <>
      {/* Draggable Wave Buddy Orb */}
      <div
        ref={orbRef}
        style={orbStyle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="fixed z-50 flex flex-col items-center select-none touch-none cursor-grab active:cursor-grabbing"
      >
        <div
          className={`relative w-[68px] h-[68px] rounded-full p-[3px] transition-transform ${
            isRecording
              ? 'bg-rose-500 shadow-[0_0_26px_rgba(244,63,94,0.75)] scale-105 animate-pulse'
              : 'bg-gradient-to-br from-[#FFE88A] via-[#D4AF37] to-[#7A5C00] shadow-[0_10px_28px_rgba(0,0,0,0.85),0_0_20px_rgba(212,175,55,0.38)] hover:scale-105'
          }`}
        >
          <div className="w-full h-full rounded-full overflow-hidden bg-[#0B0B10] relative flex items-center justify-center">
            <img
              src="./assets/aistudio/icon_49b43d07.png"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = './icon.png';
              }}
              alt="Wave Buddy"
              className="w-full h-full object-cover pointer-events-none"
            />
            {isRecording && (
              <div className="absolute inset-0 bg-rose-950/65 flex items-center justify-center">
                <Square className="w-5 h-5 text-white fill-current" />
              </div>
            )}
          </div>
        </div>

        <span className="mt-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#0B0B10]/95 text-[#F5D675] border border-[#D4AF37]/60 shadow whitespace-nowrap pointer-events-none">
          {isRecording
            ? `Listening ${formatTime(elapsedSeconds)}`
            : isMini
              ? 'Wave Buddy'
              : 'Wave Buddy'}
        </span>
      </div>

      {/* Mini Mode Live Status Banner */}
      {(isMini || statusText) && statusText && (
        <div className="fixed left-4 bottom-5 z-40 max-w-[230px] px-3 py-1.5 rounded-full bg-[#13131D]/95 border border-white/15 text-xs text-[#EBE6DA] shadow-lg truncate">
          {statusText}
        </div>
      )}

      {/* Wave Buddy Action Menu */}
      {menuOpen && (
        <div
          className="fixed right-4 bottom-28 z-50 w-64 rounded-2xl border border-[#D4AF37]/60 bg-[#13131D]/95 backdrop-blur-md p-3 shadow-2xl space-y-1.5"
        >
          <div className="flex items-center justify-between px-1.5 pb-1.5 border-b border-white/10">
            <div className="flex items-center gap-2">
              <img
                src="./assets/aistudio/icon_49b43d07.png"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = './icon.png';
                }}
                alt="Wave Buddy"
                className="w-5 h-5 rounded-full object-cover"
              />
              <span className="text-xs font-semibold text-[#F5D675]">Wave Buddy</span>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="p-1 text-[#9C9689] hover:text-white"
              aria-label="Close Wave Buddy menu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setChatOpen(true);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#1C1C2B] hover:bg-[#26263A] text-xs font-medium text-[#F8F4EA] transition-colors text-left"
          >
            <MessageSquare className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>Talk to AI</span>
          </button>

          <button
            type="button"
            onClick={() => toggleVoiceCapture('transcribe')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors text-left ${
              isRecording && recordTarget === 'transcribe'
                ? 'bg-rose-500 text-white'
                : 'bg-[#1C1C2B] hover:bg-[#26263A] text-[#F8F4EA]'
            }`}
          >
            {isRecording && recordTarget === 'transcribe' ? (
              <Square className="w-4 h-4 fill-current shrink-0" />
            ) : (
              <Mic className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>
              {isRecording && recordTarget === 'transcribe'
                ? 'Stop & Save Transcript'
                : 'Record & Transcribe'}
            </span>
          </button>

          {isMini ? (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setChatOpen(false);
                onExitMini();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#1C1C2B] hover:bg-[#26263A] text-xs font-medium text-[#F8F4EA] transition-colors text-left"
            >
              <Home className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Return to App</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onEnterMini();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#1C1C2B] hover:bg-[#26263A] text-xs font-medium text-[#F8F4EA] transition-colors text-left"
            >
              <Minimize2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Collapse to Buddy</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenPermissions();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#1C1C2B] hover:bg-[#26263A] text-xs font-medium text-[#F8F4EA] transition-colors text-left"
          >
            <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Permissions &amp; Setup</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setChatOpen(false);
              onLeaveApp();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#1C1C2B] hover:bg-rose-500/20 text-xs font-medium text-rose-200 transition-colors text-left"
          >
            <LogOut className="w-4 h-4 text-rose-400 shrink-0" />
            <span>Leave / Exit</span>
          </button>

          {!isMini && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setHidden(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/5 text-xs text-[#9C9689] transition-colors text-left"
            >
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Hide Buddy</span>
            </button>
          )}
        </div>
      )}

      {/* Wave Buddy AI Voice + Text Chat Window */}
      {chatOpen && (
        <div className="fixed right-4 bottom-28 z-50 w-[min(92vw,360px)] rounded-2xl border border-[#D4AF37]/70 bg-[#13131D]/98 backdrop-blur-md p-3.5 shadow-2xl flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <img
                src="./assets/aistudio/icon_49b43d07.png"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = './icon.png';
                }}
                alt="Wave Buddy"
                className="w-5 h-5 rounded-full object-cover"
              />
              <span className="text-xs font-semibold text-[#F5D675]">Wave Buddy AI</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVoiceReplyEnabled((v) => !v)}
                title={voiceReplyEnabled ? 'Voice replies enabled' : 'Voice replies muted'}
                className="p-1.5 rounded-lg text-[#C8C2B6] hover:text-white hover:bg-white/10"
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="p-1.5 rounded-lg text-[#9C9689] hover:text-white hover:bg-white/10"
                aria-label="Close Wave Buddy chat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto rounded-xl bg-[#0B0B10] border border-white/10 p-3 space-y-2.5">
            {chatLogs.map((entry) => (
              <div
                key={entry.id}
                className={`text-xs leading-relaxed rounded-lg px-2.5 py-2 ${
                  entry.role === 'user'
                    ? 'bg-[#1D1D2C] text-[#F8F4EA] ml-6 border border-[#D4AF37]/30'
                    : entry.role === 'system'
                      ? 'bg-rose-500/10 text-rose-200 border border-rose-500/30'
                      : 'bg-[#151521] text-[#DDD7CA] mr-4 border border-white/10'
                }`}
              >
                <span className="block text-[10px] font-semibold text-[#D4AF37] mb-0.5">
                  {entry.role === 'user' ? 'You' : entry.role === 'system' ? 'Notice' : 'Wave Buddy'}
                </span>
                <span className="whitespace-pre-wrap">{entry.text}</span>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatInput.trim() || busy) return;
              const q = chatInput;
              setChatInput('');
              askBuddyAI(q);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask about transcript or talk..."
              className="flex-1 bg-[#0B0B10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={busy || !chatInput.trim()}
              className="px-3 py-2 rounded-lg bg-[#D4AF37] text-[#0B0B10] font-semibold text-xs disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => toggleVoiceCapture('talk')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                isRecording && recordTarget === 'talk'
                  ? 'bg-rose-500 text-white'
                  : 'bg-[#1D1D2C] border border-[#D4AF37]/40 text-[#F5D675] hover:border-[#D4AF37]'
              }`}
            >
              {isRecording && recordTarget === 'talk' ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop &amp; Send ({formatTime(elapsedSeconds)})</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  <span>Speak to AI</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy || !activeDoc}
              onClick={() => askBuddyAI('Summarize this transcript in 5 concise bullet points.')}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-[#1C1C2B] border border-white/10 text-[#EAE4D7] hover:border-[#D4AF37]/60 disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Summarize</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
