package com.wavelord.transcriber;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.Locale;

public class FloatingBuddy extends Service {
    private static boolean isRunning = false;
    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private WebView web;
    private TextToSpeech tts;
    private boolean dragging = false;
    private float downX = 0, downY = 0;
    private int startX = 0, startY = 0;
    private int screenW = 1080, screenH = 1920;
    private boolean chatOpen = false;
    private boolean miniChatOpen = false;
    private float density = 2.6f;

    private int dp(int v) {
        return (int) (v * density + 0.5f);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        if (isRunning) {
            stopSelf();
            return;
        }
        isRunning = true;
        super.onCreate();

        try {
            String chId = "wavelord_transcriber_floating";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    chId,
                    "Wavelord Transcriber",
                    NotificationManager.IMPORTANCE_LOW
                );
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.createNotificationChannel(ch);
            }
            Notification n;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                n = new Notification.Builder(this, chId)
                    .setContentTitle("Wavelord Transcriber")
                    .setContentText("Wave Buddy overlay is active")
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .build();
            } else {
                n = new Notification.Builder(this)
                    .setContentTitle("Wavelord Transcriber")
                    .setContentText("Wave Buddy overlay is active")
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .build();
            }
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else if (Build.VERSION.SDK_INT >= 29) {
                startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(1, n);
            }
        } catch (Exception ignored) {}

        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        density = getResources().getDisplayMetrics().density;
        screenW = getResources().getDisplayMetrics().widthPixels;
        screenH = getResources().getDisplayMetrics().heightPixels;

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        web.setBackgroundColor(0);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                    boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
                        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                    if (granted) {
                        request.grant(request.getResources());
                    } else {
                        request.deny();
                    }
                });
            }
        });

        web.addJavascriptInterface(new MiniBridge(), "AndroidMini");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                try {
                    view.evaluateJavascript(
                        "document.body.classList.add('mini'); window.__forceMini=true; window.IS_MINI=true;",
                        null
                    );
                } catch (Exception ignored) {}
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String u) {
                return false;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return false;
            }
        });

        web.loadUrl("file:///android_asset/public/index.html?mode=mini&overlay=1");

        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        params = new WindowManager.LayoutParams(
            dp(190),
            dp(220),
            type,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.LEFT;
        params.x = screenW - dp(210);
        params.y = dp(380);

        web.setOnTouchListener((v, e) -> {
            if (miniChatOpen) {
                dragging = false;
                return false;
            }
            switch (e.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    dragging = false;
                    downX = e.getRawX();
                    downY = e.getRawY();
                    startX = params.x;
                    startY = params.y;
                    return false;
                case MotionEvent.ACTION_MOVE:
                    float dx = e.getRawX() - downX;
                    float dy = e.getRawY() - downY;
                    if (!dragging && (Math.abs(dx) > 28 || Math.abs(dy) > 28)) {
                        if (chatOpen && e.getY() > dp(110)) {
                            return false;
                        }
                        dragging = true;
                    }
                    if (dragging) {
                        params.x = startX + (int) dx;
                        params.y = startY + (int) dy;
                        if (params.x < 0) params.x = 0;
                        if (params.y < 0) params.y = 0;
                        if (params.x + params.width > screenW) params.x = screenW - params.width;
                        if (params.y + params.height > screenH) params.y = screenH - params.height;
                        try { wm.updateViewLayout(web, params); } catch (Exception ignored) {}
                        return true;
                    }
                    return false;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    boolean wasDragging = dragging;
                    dragging = false;
                    return wasDragging;
            }
            return false;
        });

        try { wm.addView(web, params); } catch (Exception ignored) {}

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                try { tts.setLanguage(Locale.US); } catch (Exception ignored) {}
            }
        });
    }

    private void openApp() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(i);
        } catch (Exception ignored) {}
        stopSelf();
    }

    private void updateFocus() {
        try {
            if (chatOpen || miniChatOpen) {
                params.flags &= ~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            } else {
                params.flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            }
            wm.updateViewLayout(web, params);
        } catch (Exception ignored) {}
    }

    public class MiniBridge {
        @JavascriptInterface public void minimize() {}
        @JavascriptInterface public void expand() { openApp(); }
        @JavascriptInterface public void exit() { stopSelf(); }

        @JavascriptInterface
        public boolean hasOverlayPermission() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(FloatingBuddy.this);
        }

        @JavascriptInterface
        public boolean hasMicPermission() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
                checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestMicPermission() {
            openApp();
        }

        @JavascriptInterface
        public void speak(final String text) {
            try {
                if (tts != null && text != null && !text.trim().isEmpty()) {
                    String clean = text.replaceAll("<[^>]*>", "").replaceAll("\\s+", " ").trim();
                    if (clean.length() > 300) clean = clean.substring(0, 300);
                    tts.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "wb1");
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void testVoice() {
            speak("Hello! Wave Buddy is listening.");
        }

        @JavascriptInterface
        public void setChatOpen(final boolean open) {
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                try {
                    chatOpen = open;
                    updateFocus();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setMiniChatOpen(final boolean open) {
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                try {
                    miniChatOpen = open;
                    updateFocus();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setWindowSize(final int w, final int h) {
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                try {
                    chatOpen = (w > 240);
                    int oldCenterX = params.x + params.width / 2;
                    int oldTopY = params.y;
                    int nw = Math.max(180, w);
                    int nh = Math.max(200, h);
                    params.width = dp(nw);
                    params.height = dp(nh);
                    params.x = oldCenterX - params.width / 2;
                    params.y = oldTopY;
                    if (params.y + params.height > screenH) params.y = screenH - params.height;
                    if (params.y < 0) params.y = 0;
                    if (params.x + params.width > screenW) params.x = screenW - params.width;
                    if (params.x < 0) params.x = 0;
                    wm.updateViewLayout(web, params);
                    updateFocus();
                } catch (Exception ignored) {}
            });
        }
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        super.onDestroy();
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Exception ignored) {}
        try { if (web != null) wm.removeView(web); } catch (Exception ignored) {}
    }
}
