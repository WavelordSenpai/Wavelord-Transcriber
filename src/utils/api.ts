export interface AndroidMiniBridge {
  minimize?: () => void;
  expand?: () => void;
  exit?: () => void;
  speak?: (text: string) => void;
  testVoice?: () => void;
  setWindowSize?: (w: number, h: number) => void;
  setChatOpen?: (open: boolean) => void;
  setMiniChatOpen?: (open: boolean) => void;
  hasOverlayPermission?: () => boolean;
  hasMicPermission?: () => boolean;
  requestMicPermission?: () => void;
  requestOverlayPermission?: () => void;
}

declare global {
  interface Window {
    AndroidMini?: AndroidMiniBridge;
    __forceMini?: boolean;
    IS_MINI?: boolean;
  }
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  if (window.location.protocol !== 'file:') return '';
  const stored = localStorage.getItem('wavelordApiBase') || '';
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  return (stored || envBase).replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) {
    localStorage.setItem('wavelordApiBase', clean);
  } else {
    localStorage.removeItem('wavelordApiBase');
  }
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  return base ? `${base}${path}` : path;
}

export function isNativeAndroid(): boolean {
  return typeof window !== 'undefined' && typeof window.AndroidMini !== 'undefined';
}

export function isOverlayLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search);
  return q.get('overlay') === '1' || q.get('mode') === 'mini' || Boolean(window.__forceMini);
}

export const nativeBridge = {
  minimize(): boolean {
    if (window.AndroidMini?.minimize) {
      window.AndroidMini.minimize();
      return true;
    }
    return false;
  },
  expand(): boolean {
    if (window.AndroidMini?.expand) {
      window.AndroidMini.expand();
      return true;
    }
    return false;
  },
  exit(): boolean {
    if (window.AndroidMini?.exit) {
      window.AndroidMini.exit();
      return true;
    }
    return false;
  },
  setWindowSize(w: number, h: number): void {
    try {
      window.AndroidMini?.setWindowSize?.(w, h);
    } catch {
      // ignore
    }
  },
  setChatOpen(open: boolean): void {
    try {
      window.AndroidMini?.setChatOpen?.(open);
    } catch {
      // ignore
    }
  },
  setMiniChatOpen(open: boolean): void {
    try {
      window.AndroidMini?.setMiniChatOpen?.(open);
    } catch {
      // ignore
    }
  },
  hasOverlayPermission(): boolean {
    try {
      if (window.AndroidMini?.hasOverlayPermission) {
        return Boolean(window.AndroidMini.hasOverlayPermission());
      }
    } catch {
      // ignore
    }
    return true;
  },
  hasMicPermission(): boolean | null {
    try {
      if (window.AndroidMini?.hasMicPermission) {
        return Boolean(window.AndroidMini.hasMicPermission());
      }
    } catch {
      // ignore
    }
    return null;
  },
  requestMicPermission(): void {
    try {
      window.AndroidMini?.requestMicPermission?.();
    } catch {
      // ignore
    }
  },
  requestOverlayPermission(): void {
    try {
      window.AndroidMini?.requestOverlayPermission?.();
    } catch {
      // ignore
    }
  },
};

export function speakAloud(text: string): void {
  const clean = text.replace(/[*_`#>-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return;

  if (window.AndroidMini?.speak) {
    try {
      window.AndroidMini.speak(clean.slice(0, 300));
      return;
    } catch {
      // fallback to Web Speech API
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean.slice(0, 400));
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
    } catch {
      // ignore
    }
  }
}
