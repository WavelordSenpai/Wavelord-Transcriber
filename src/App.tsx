import { useEffect, useState } from 'react';
import { Link2, Loader2, Mic, Minimize2, Play, ShieldCheck, Upload } from 'lucide-react';
import type {
  HighlightColor,
  SourcePlatform,
  TranscriptDocument,
  TranscriptSegment,
} from './types';
import { countWords } from './utils/format';
import { apiUrl, isNativeAndroid, isOverlayLaunch, nativeBridge } from './utils/api';
import { VideoPlayer } from './components/VideoPlayer';
import { TranscriptPane } from './components/TranscriptPane';
import { InsightsPanel } from './components/InsightsPanel';
import { VoiceUploadPanel } from './components/VoiceUploadPanel';
import { LibraryView } from './components/LibraryView';
import { WaveBuddy } from './components/WaveBuddy';
import { PermissionsModal } from './components/PermissionsModal';

const STORAGE_KEY = 'wavelordLibrary_v2';
const SAMPLE_YOUTUBE_URL = 'https://www.youtube.com/watch?v=UF8uR6Z6KLc';

function loadLibrary(): TranscriptDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const legacyRaw = localStorage.getItem('wavelordTranscripts');
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (Array.isArray(legacy)) {
        return legacy.map((item, idx) => ({
          id: `legacy-${idx}-${Date.now()}`,
          title: item.url || 'Saved Transcript',
          url: item.url,
          platform: 'youtube' as const,
          segments: [],
          rawText: item.text || '',
          highlights: [],
          notes: [],
          chatHistory: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }));
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

export function App() {
  const [page, setPage] = useState<'workspace' | 'upload' | 'library'>('workspace');
  const [isMini, setIsMini] = useState<boolean>(() => isOverlayLaunch());
  const [leftApp, setLeftApp] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);

  const [library, setLibrary] = useState<TranscriptDocument[]>(() => loadLibrary());
  const [activeDoc, setActiveDoc] = useState<TranscriptDocument | null>(() => {
    const initial = loadLibrary();
    return initial.length > 0 ? initial[0] : null;
  });

  const [urlInput, setUrlInput] = useState('');
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [mediaObjectUrl, setMediaObjectUrl] = useState<string | null>(null);
  const [mediaMimeType, setMediaMimeType] = useState<string | undefined>(undefined);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(library.slice(0, 40)));
    } catch {
      // Ignore quota errors
    }
  }, [library]);

  useEffect(() => {
    if (isMini) {
      document.body.classList.add('mini');
    } else {
      document.body.classList.remove('mini');
    }
  }, [isMini]);

  const upsertDocument = (doc: TranscriptDocument) => {
    setActiveDoc(doc);
    setLibrary((prev) => {
      const exists = prev.some((item) => item.id === doc.id);
      if (exists) {
        return prev.map((item) => (item.id === doc.id ? doc : item));
      }
      return [doc, ...prev];
    });
  };

  const updateActiveDoc = (updater: (prev: TranscriptDocument) => TranscriptDocument) => {
    setActiveDoc((current) => {
      if (!current) return null;
      const next = updater(current);
      setLibrary((prevLib) => {
        const exists = prevLib.some((item) => item.id === next.id);
        return exists
          ? prevLib.map((item) => (item.id === next.id ? next : item))
          : [next, ...prevLib];
      });
      return next;
    });
  };

  const handleTranscribeUrl = async (targetUrl?: string) => {
    const cleanUrl = (targetUrl ?? urlInput).trim();
    if (!cleanUrl) {
      setUrlError('Paste a YouTube video link or direct audio/video URL first.');
      return;
    }
    if (targetUrl) setUrlInput(targetUrl);

    setLoadingUrl(true);
    setUrlError(null);

    try {
      const res = await fetch(apiUrl('/api/transcript'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanUrl }),
      });
      const data = (await res.json()) as {
        platform?: SourcePlatform;
        videoId?: string;
        url?: string;
        title?: string;
        author?: string;
        thumbnailUrl?: string;
        language?: string;
        source?: string;
        segments?: TranscriptSegment[];
        text?: string;
        error?: string;
      };

      if (!res.ok || !data.text) {
        throw new Error(data.error || 'Could not extract transcript from this link.');
      }

      if (mediaObjectUrl) {
        URL.revokeObjectURL(mediaObjectUrl);
        setMediaObjectUrl(null);
        setMediaMimeType(undefined);
      }

      const now = new Date().toISOString();
      const newDoc: TranscriptDocument = {
        id: `doc-${Date.now()}`,
        title: data.title || cleanUrl,
        author: data.author,
        url: data.url || cleanUrl,
        videoId: data.videoId,
        thumbnailUrl: data.thumbnailUrl,
        platform: data.platform || 'youtube',
        language: data.language || 'en',
        extractionSource: data.source,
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

      upsertDocument(newDoc);
      setPage('workspace');
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Failed to transcribe link.');
    } finally {
      setLoadingUrl(false);
    }
  };

  const handleSeek = (seconds: number) => {
    setSeekRequest((prev) => ({ seconds, nonce: (prev?.nonce || 0) + 1 }));
  };

  const handleAddHighlight = (segment: TranscriptSegment, color: HighlightColor) => {
    updateActiveDoc((prev) => ({
      ...prev,
      highlights: [
        ...prev.highlights,
        {
          id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          segmentId: segment.id,
          start: segment.start,
          text: segment.text,
          note: '',
          color,
          createdAt: new Date().toISOString(),
        },
      ],
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleRemoveHighlight = (highlightId: string) => {
    updateActiveDoc((prev) => ({
      ...prev,
      highlights: prev.highlights.filter((h) => h.id !== highlightId),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleStartNew = () => {
    setActiveDoc(null);
    setUrlInput('');
    setUrlError(null);
    if (mediaObjectUrl) {
      URL.revokeObjectURL(mediaObjectUrl);
      setMediaObjectUrl(null);
      setMediaMimeType(undefined);
    }
    setPage('workspace');
  };

  const enterMiniMode = () => {
    if (isNativeAndroid() && !isOverlayLaunch()) {
      if (!nativeBridge.hasOverlayPermission()) {
        setPermissionsOpen(true);
        return;
      }
      if (nativeBridge.minimize()) return;
    }
    setIsMini(true);
    nativeBridge.setWindowSize(190, 220);
  };

  const exitMiniMode = () => {
    if (isOverlayLaunch() && isNativeAndroid()) {
      if (nativeBridge.expand()) return;
    }
    setIsMini(false);
    setLeftApp(false);
    nativeBridge.setWindowSize(520, 800);
  };

  const leaveApp = () => {
    if (isNativeAndroid()) {
      if (nativeBridge.exit()) return;
    }
    setIsMini(false);
    setLeftApp(true);
  };

  if (leftApp) {
    return (
      <div className="min-h-screen bg-[#0B0B10] text-[#F3EFE6] flex flex-col items-center justify-center p-6 text-center">
        <img
          src="./assets/aistudio/icon_49b43d07.png"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = './icon.png';
          }}
          alt="Wavelord Transcriber"
          className="w-20 h-20 rounded-2xl border border-[#D4AF37]/50 shadow-xl mb-5"
        />
        <h1 className="text-2xl font-bold text-[#F8F4EA]">Wavelord Transcriber</h1>
        <p className="text-sm text-[#9C9689] mt-2 max-w-sm">
          Session paused. Your transcripts, highlights, and notes remain saved in your Library.
        </p>
        <button
          type="button"
          onClick={() => setLeftApp(false)}
          className="mt-6 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] transition-colors"
        >
          Return to Wavelord
        </button>
      </div>
    );
  }

  return (
    <div className={isMini ? 'min-h-screen bg-transparent' : 'min-h-screen bg-[#0B0B10] text-[#F3EFE6] flex flex-col'}>
      {!isMini && (
        <>
          {/* 3-Zone Top Bar */}
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B0B10]/95 backdrop-blur-sm">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
              <button
                type="button"
                onClick={() => setPage('workspace')}
                className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#F8F4EA] hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
              >
                <img
                  src="./assets/aistudio/icon_49b43d07.png"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = './icon.png';
                  }}
                  alt=""
                  className="w-7 h-7 rounded-lg object-cover border border-[#D4AF37]/40"
                />
                <span>Wavelord</span>
              </button>

              <nav className="flex items-center gap-5 sm:gap-6 text-sm font-medium overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setPage('workspace')}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    page === 'workspace'
                      ? 'text-[#D4AF37] border-b border-[#D4AF37]'
                      : 'text-[#A8A295] hover:text-[#F8F4EA]'
                  }`}
                >
                  Workspace
                </button>
                <button
                  type="button"
                  onClick={() => setPage('upload')}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    page === 'upload'
                      ? 'text-[#D4AF37] border-b border-[#D4AF37]'
                      : 'text-[#A8A295] hover:text-[#F8F4EA]'
                  }`}
                >
                  Voice &amp; Upload
                </button>
                <button
                  type="button"
                  onClick={() => setPage('library')}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    page === 'library'
                      ? 'text-[#D4AF37] border-b border-[#D4AF37]'
                      : 'text-[#A8A295] hover:text-[#F8F4EA]'
                  }`}
                >
                  Library ({library.length})
                </button>
              </nav>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPermissionsOpen(true)}
                  title="Microphone & Overlay Permissions"
                  className="p-2 rounded-lg border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/60 transition-colors"
                  aria-label="Permissions & Setup"
                >
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                </button>
                <button
                  type="button"
                  onClick={enterMiniMode}
                  title="Collapse into floating Wave Buddy"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Minimize</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartNew}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] transition-colors whitespace-nowrap shrink-0"
                >
                  New Transcript
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 pb-24">
            {page === 'upload' && (
              <VoiceUploadPanel
                onTranscribed={(doc, objUrl, mime) => {
                  if (mediaObjectUrl) URL.revokeObjectURL(mediaObjectUrl);
                  setMediaObjectUrl(objUrl);
                  setMediaMimeType(mime);
                  upsertDocument(doc);
                  setPage('workspace');
                }}
              />
            )}

            {page === 'library' && (
              <LibraryView
                items={library}
                onOpen={(doc) => {
                  if (mediaObjectUrl) {
                    URL.revokeObjectURL(mediaObjectUrl);
                    setMediaObjectUrl(null);
                    setMediaMimeType(undefined);
                  }
                  setActiveDoc(doc);
                  setPage('workspace');
                }}
                onDelete={(id) => {
                  setLibrary((prev) => prev.filter((item) => item.id !== id));
                  if (activeDoc?.id === id) setActiveDoc(null);
                }}
              />
            )}

            {page === 'workspace' && (
              <div className="space-y-6">
                {/* URL Intake Bar */}
                <section className="rounded-xl border border-white/10 bg-[#13131D] p-4">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleTranscribeUrl();
                    }}
                    className="flex flex-col sm:flex-row gap-3"
                  >
                    <div className="relative flex-1">
                      <Link2 className="w-4 h-4 text-[#8A8478] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="Paste YouTube link (watch, shorts, live, youtu.be) or direct .mp4 / .mp3 URL..."
                        className="w-full bg-[#0B0B10] border border-white/10 rounded-lg pl-10 pr-4 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#6E695E] focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        disabled={loadingUrl}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                      >
                        {loadingUrl && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{loadingUrl ? 'Transcribing...' : 'Transcribe Link'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingUrl}
                        onClick={() => handleTranscribeUrl(SAMPLE_YOUTUBE_URL)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium border border-white/10 bg-[#1B1B29] text-[#EAE4D7] hover:border-[#D4AF37]/60 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Sample Video</span>
                      </button>
                    </div>
                  </form>

                  {urlError && (
                    <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
                      <span>{urlError}</span>
                      <button
                        type="button"
                        onClick={() => setPage('upload')}
                        className="font-semibold text-[#F5D675] hover:underline whitespace-nowrap"
                      >
                        Upload Video / Audio Instead
                      </button>
                    </div>
                  )}
                </section>

                {/* Empty Welcome State OR Active 2-Column Workspace */}
                {!activeDoc ? (
                  <section className="rounded-xl border border-white/10 bg-[#13131D] p-8 sm:p-12">
                    <div className="max-w-2xl mx-auto text-center space-y-4">
                      <h1
                        className="text-3xl sm:text-4xl font-bold text-[#F8F4EA] tracking-tight"
                        style={{ textWrap: 'balance' }}
                      >
                        Turn any video or voice note into searchable highlights and AI notes
                      </h1>
                      <p className="text-sm sm:text-base text-[#9C9689] leading-relaxed">
                        Paste a YouTube link above for instant timestamped captions, upload any video or audio file, or tap the floating Wave Buddy orb to speak to AI and transcribe hands-free.
                      </p>

                      <div className="pt-4 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleTranscribeUrl(SAMPLE_YOUTUBE_URL)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] transition-colors whitespace-nowrap"
                        >
                          <Play className="w-4 h-4" />
                          <span>Try Sample YouTube Video</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPage('upload')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-white/10 bg-[#1B1B29] text-[#F3EFE6] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap"
                        >
                          <Upload className="w-4 h-4 text-[#D4AF37]" />
                          <span>Upload Video / Audio</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPage('upload')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-white/10 bg-[#1B1B29] text-[#F3EFE6] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap"
                        >
                          <Mic className="w-4 h-4 text-[#D4AF37]" />
                          <span>Record Voice Note</span>
                        </button>
                      </div>
                    </div>
                  </section>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-col gap-1 px-1">
                      <h1 className="text-xl sm:text-2xl font-bold text-[#F8F4EA] tracking-tight">
                        {activeDoc.title}
                      </h1>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#9C9689] tabular-nums">
                        {activeDoc.author && (
                          <>
                            <span>{activeDoc.author}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="capitalize">{activeDoc.platform.replace('-', ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{countWords(activeDoc.rawText).toLocaleString()} words</span>
                        {activeDoc.language && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Language: {activeDoc.language.toUpperCase()}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{activeDoc.highlights.length} highlights</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-7 space-y-4">
                        <VideoPlayer
                          doc={activeDoc}
                          mediaUrl={mediaObjectUrl}
                          mediaMimeType={mediaMimeType}
                          seekRequest={seekRequest}
                        />
                        <TranscriptPane
                          doc={activeDoc}
                          onSeek={handleSeek}
                          onAddHighlight={handleAddHighlight}
                          onRemoveHighlight={handleRemoveHighlight}
                          onUpdateRawText={(text) =>
                            updateActiveDoc((prev) => ({
                              ...prev,
                              rawText: text,
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                        />
                      </div>

                      <div className="lg:col-span-5 lg:sticky lg:top-22">
                        <InsightsPanel
                          doc={activeDoc}
                          onSeek={handleSeek}
                          onUpdateDoc={updateActiveDoc}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </main>
        </>
      )}

      {/* Draggable Floating Wave Buddy (active in both Full Workspace and Collapsed Mini/Overlay mode) */}
      <WaveBuddy
        isMini={isMini}
        activeDoc={activeDoc}
        onEnterMini={enterMiniMode}
        onExitMini={exitMiniMode}
        onLeaveApp={leaveApp}
        onOpenPermissions={() => setPermissionsOpen(true)}
        onTranscribed={(doc, objUrl, mime) => {
          if (mediaObjectUrl) URL.revokeObjectURL(mediaObjectUrl);
          setMediaObjectUrl(objUrl);
          setMediaMimeType(mime);
          upsertDocument(doc);
          if (!isMini) setPage('workspace');
        }}
      />

      <PermissionsModal open={permissionsOpen} onClose={() => setPermissionsOpen(false)} />
    </div>
  );
}

export default App;
