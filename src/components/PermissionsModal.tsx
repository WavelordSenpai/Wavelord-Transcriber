import { useEffect, useState } from 'react';
import { CheckCircle2, Layers, Mic, Server, ShieldAlert, X } from 'lucide-react';
import { getApiBaseUrl, isNativeAndroid, nativeBridge, setApiBaseUrl } from '../utils/api';

interface PermissionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function PermissionsModal({ open, onClose }: PermissionsModalProps) {
  const [micStatus, setMicStatus] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [overlayGranted, setOverlayGranted] = useState<boolean>(true);
  const [backendUrl, setBackendUrl] = useState<string>(() => getApiBaseUrl());
  const [feedback, setFeedback] = useState<string | null>(null);
  const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
  const native = isNativeAndroid();

  const refreshStatuses = async () => {
    setOverlayGranted(nativeBridge.hasOverlayPermission());
    const nativeMic = nativeBridge.hasMicPermission();
    if (nativeMic === true) {
      setMicStatus('granted');
      return;
    }
    if (nativeMic === false) {
      setMicStatus('prompt');
      return;
    }
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        setMicStatus(res.state);
      }
    } catch {
      setMicStatus('unknown');
    }
  };

  useEffect(() => {
    if (open) {
      setFeedback(null);
      refreshStatuses();
    }
  }, [open]);

  if (!open) return null;

  const requestMicrophone = async () => {
    setFeedback(null);
    nativeBridge.requestMicPermission();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicStatus('granted');
      setFeedback('Microphone permission granted.');
    } catch (err) {
      setMicStatus('denied');
      setFeedback(
        err instanceof Error
          ? `Microphone permission blocked: ${err.message}`
          : 'Please allow microphone access in your browser or Android App Settings.'
      );
    }
  };

  const requestOverlay = () => {
    if (native) {
      nativeBridge.requestOverlayPermission();
      setFeedback('Enable "Display over other apps" in Android settings, then return here.');
    }
  };

  const saveBackend = () => {
    setApiBaseUrl(backendUrl);
    setFeedback('Saved Netlify server URL for APK.');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#13131D] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="text-base font-semibold text-[#F8F4EA]">Permissions &amp; Overlay Setup</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#9C9689] hover:text-white hover:bg-white/10"
            aria-label="Close permissions dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {/* Microphone Permission */}
          <div className="rounded-xl border border-white/10 bg-[#0B0B10] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Mic className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#F8F4EA]">Microphone Access</p>
                <p className="text-[11px] text-[#9C9689] mt-0.5">
                  Required to talk to Wave Buddy and record voice notes.
                </p>
              </div>
            </div>

            {micStatus === 'granted' ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                <span>Allowed</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={requestMicrophone}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] shrink-0"
              >
                Allow Mic
              </button>
            )}
          </div>

          {/* Floating Overlay Permission */}
          <div className="rounded-xl border border-white/10 bg-[#0B0B10] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Layers className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#F8F4EA]">Floating Wave Buddy Overlay</p>
                <p className="text-[11px] text-[#9C9689] mt-0.5">
                  {native
                    ? 'Allows Wave Buddy to float over YouTube and other Android apps.'
                    : 'Collapses the workspace into the draggable Wave Buddy orb.'}
                </p>
              </div>
            </div>

            {native ? (
              overlayGranted ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Allowed</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={requestOverlay}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0B0B10] hover:bg-[#E5C14F] shrink-0"
                >
                  Enable
                </button>
              )
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-400 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                <span>Ready</span>
              </span>
            )}
          </div>

          {/* APK Backend URL (only shown inside file:// Android APK) */}
          {isFileProtocol && (
            <div className="rounded-xl border border-white/10 bg-[#0B0B10] p-3.5 space-y-2">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#D4AF37]" />
                <p className="text-xs font-semibold text-[#F8F4EA]">Netlify Backend URL</p>
              </div>
              <p className="text-[11px] text-[#9C9689]">
                Point this Android APK to your deployed Netlify site URL so transcription and AI work offline-packaged.
              </p>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={backendUrl}
                  onChange={(e) => setBackendUrl(e.target.value)}
                  placeholder="https://your-app.netlify.app"
                  className="flex-1 bg-[#13131D] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-[#F3EFE6] focus:outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="button"
                  onClick={saveBackend}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1B1B29] border border-white/15 text-[#F8F4EA] hover:border-[#D4AF37]"
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </div>

        {feedback && (
          <div className="rounded-lg border border-white/10 bg-[#0B0B10] px-3 py-2 text-xs text-[#F5D675] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#1B1B29] border border-white/15 text-[#F8F4EA] hover:border-[#D4AF37]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
