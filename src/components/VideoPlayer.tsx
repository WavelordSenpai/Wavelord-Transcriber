import { useEffect, useRef } from 'react';
import { ExternalLink, FileAudio, Film } from 'lucide-react';
import type { TranscriptDocument } from '../types';

interface VideoPlayerProps {
  doc: TranscriptDocument;
  mediaUrl: string | null;
  mediaMimeType?: string;
  seekRequest: { seconds: number; nonce: number } | null;
}

export function VideoPlayer({ doc, mediaUrl, mediaMimeType, seekRequest }: VideoPlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!seekRequest) return;
    const { seconds } = seekRequest;

    if (doc.videoId && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }),
        '*'
      );
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*'
      );
    }

    if (mediaRef.current) {
      mediaRef.current.currentTime = seconds;
      mediaRef.current.play().catch(() => {});
    }
  }, [seekRequest, doc.videoId]);

  if (doc.videoId) {
    return (
      <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
        <div className="aspect-video w-full">
          <iframe
            ref={iframeRef}
            className="w-full h-full"
            src={`https://www.youtube.com/embed/${doc.videoId}?enablejsapi=1&rel=0`}
            title={doc.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    );
  }

  const resolvedMedia = mediaUrl || (doc.platform === 'media-url' ? doc.url : null);
  if (resolvedMedia) {
    const isVideo =
      mediaMimeType?.startsWith('video/') ||
      /\.(mp4|mov|mkv|webm|m4v)(\?|$)/i.test(resolvedMedia);

    if (isVideo) {
      return (
        <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
          <video
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={resolvedMedia}
            controls
            className="w-full aspect-video bg-black"
          />
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-white/10 bg-[#13131D] p-4 flex flex-col gap-3">
        <div className="flex items-center gap-3 text-sm text-[#D6D0C4]">
          <FileAudio className="w-5 h-5 text-[#D4AF37] shrink-0" />
          <span className="truncate font-medium">{doc.title}</span>
        </div>
        <audio
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={resolvedMedia}
          controls
          className="w-full"
        />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-white/10 bg-[#13131D] p-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <Film className="w-5 h-5 text-[#D4AF37] shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-[#F3EFE6] truncate">{doc.title}</p>
          <p className="text-xs text-[#9C9689] truncate">
            {doc.platform === 'voice-note' ? 'Voice recording transcript' : 'Saved transcript'}
          </p>
        </div>
      </div>
      {doc.url && (
        <a
          href={doc.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-[#D4AF37] hover:underline whitespace-nowrap shrink-0"
        >
          <span>Open Source</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      )}
    </div>
  );
}
