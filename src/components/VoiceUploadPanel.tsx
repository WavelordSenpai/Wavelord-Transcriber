import { useEffect, useRef, useState } from 'react';
import { FileAudio, Mic, Square, Upload } from 'lucide-react';
import type { TranscriptDocument, TranscriptSegment } from '../types';
import { apiUrl } from '../utils/api';
import { formatTime } from '../utils/format';

interface VoiceUploadPanelProps {
  onTranscribed: (doc: TranscriptDocument, mediaUrl: string, mimeType: string) => void;
}

export function VoiceUploadPanel({ onTranscribed }: VoiceUploadPanelProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const uploadBlobForTranscription = async (
    blob: Blob,
    filename: string,
    platform: 'upload' | 'voice-note'
  ) => {
    setBusy(true);
    setError(null);
    setStatusMessage(`Transcribing "${filename}" with AI...`);

    const objectUrl = URL.createObjectURL(blob);
    try {
      const formData = new FormData();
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
        throw new Error(data.error || 'Transcription failed');
      }

      const now = new Date().toISOString();
      const doc: TranscriptDocument = {
        id: `doc-${Date.now()}`,
        title: data.title || filename,
        platform,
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
            content: 'Key Notes',
            body: '',
            open: true,
          },
        ],
        chatHistory: [],
        createdAt: now,
        updatedAt: now,
      };

      setStatusMessage(null);
      onTranscribed(doc, objectUrl, blob.type || 'audio/webm');
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      setStatusMessage(null);
      setError(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setBusy(false);
    }
  };

  const toggleRecording = async () => {
    if (busy) return;

    if (!isRecording) {
      setError(null);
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
            setError('Recording was empty. Please speak into your microphone and try again.');
            return;
          }
          const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          uploadBlobForTranscription(blob, `Voice Note (${stamp}).webm`, 'voice-note');
        };
        recorder.start();
        recorderRef.current = recorder;
        setElapsedSeconds(0);
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setElapsedSeconds((s) => s + 1);
        }, 1000);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Microphone access failed: ${err.message}`
            : 'Microphone access was blocked.'
        );
      }
    } else {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      recorderRef.current?.stop();
    }
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file || busy) return;
    if (file.size > 50 * 1024 * 1024) {
      setError('File exceeds 50 MB limit. Please upload a smaller video or audio clip.');
      return;
    }
    uploadBlobForTranscription(file, file.name, 'upload');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-[#F8F4EA] tracking-tight">
          Transcribe Any Video, Audio File, or Voice Note
        </h2>
        <p className="text-sm text-[#9C9689] mt-1">
          Videos without public YouTube captions? Upload the MP4, MOV, WebM, MP3, or WAV file here—our server extracts the audio track and generates a timestamped AI transcript.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 p-4 text-sm text-[#F5D675]">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Upload Card */}
        <label className="rounded-xl border border-dashed border-white/20 hover:border-[#D4AF37]/70 bg-[#13131D] p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center mb-4">
            <Upload className="w-6 h-6 text-[#D4AF37]" />
          </div>
          <h3 className="text-base font-semibold text-[#F8F4EA]">Upload Video or Audio</h3>
          <p className="text-xs text-[#9C9689] mt-1.5 max-w-xs">
            Supports MP4, MOV, MKV, WebM, MP3, WAV, M4A, and OGG up to 50 MB.
          </p>
          <span className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10]">
            <FileAudio className="w-4 h-4" />
            <span>{busy ? 'Processing...' : 'Choose File'}</span>
          </span>
          <input
            type="file"
            accept="audio/*,video/*"
            disabled={busy || isRecording}
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
            className="hidden"
          />
        </label>

        {/* Voice Note Card */}
        <div className="rounded-xl border border-white/10 bg-[#13131D] p-8 flex flex-col items-center justify-center text-center">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 border ${
              isRecording
                ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                : 'bg-[#1B1B29] border-white/10 text-[#D4AF37]'
            }`}
          >
            <Mic className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-[#F8F4EA]">Live Voice Note</h3>
          <p className="text-xs text-[#9C9689] mt-1.5 max-w-xs">
            Record thoughts, meetings, or lectures directly from your microphone and transcribe instantly.
          </p>

          {isRecording && (
            <div className="mt-4 inline-flex items-center gap-2 text-xs font-mono tabular-nums text-rose-300">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Recording · {formatTime(elapsedSeconds)}</span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={toggleRecording}
            className={`mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isRecording
                ? 'bg-rose-500 text-white hover:bg-rose-600'
                : 'bg-[#1B1B29] text-[#F8F4EA] border border-white/15 hover:border-[#D4AF37]'
            }`}
          >
            {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4 text-[#D4AF37]" />}
            <span>{isRecording ? 'Stop & Transcribe' : 'Start Recording'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
