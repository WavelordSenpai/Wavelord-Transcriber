package com.wavelord.transcriber;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final int REQ_PERMISSIONS = 1001;
    private WebView web;
    private TextToSpeech tts;
    private PermissionRequest pendingWebPermission;

    private void ensureRuntimePermissions() {
        List<String> needed = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.RECORD_AUDIO);
            }
            if (Build.VERSION.SDK_INT >= 33) {
                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.POST_NOTIFICATIONS);
                }
            }
            if (!needed.isEmpty()) {
                requestPermissions(needed.toArray(new String[0]), REQ_PERMISSIONS);
            }
        }
    }

    private boolean hasMicPermissionInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasOverlayPermissionInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return Settings.canDrawOverlays(this);
    }

    private void doSpeak(String t) {
        if (t == null) return;
        String clean = t.replaceAll("<[^>]*>", "").replaceAll("\\s+", " ").trim();
        if (clean.isEmpty()) return;
        if (clean.length() > 300) clean = clean.substring(0, 300);
        final String s = clean;
        try {
            if (tts == null) {
                tts = new TextToSpeech(this, st -> {
                    try {
                        if (st == TextToSpeech.SUCCESS) {
                            try { tts.setEngineByPackageName("com.google.android.tts"); } catch (Exception ignored) {}
                            int r = tts.setLanguage(Locale.US);
                            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                                tts.setLanguage(Locale.ENGLISH);
                            }
                            tts.setSpeechRate(0.97f);
                            tts.speak(s, TextToSpeech.QUEUE_FLUSH, null, "buddy");
                        }
                    } catch (Exception ignored) {}
                });
            } else {
                try { tts.stop(); } catch (Exception ignored) {}
                tts.setLanguage(Locale.US);
                tts.speak(s, TextToSpeech.QUEUE_FLUSH, null, "buddy");
            }
        } catch (Exception ignored) {}
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ensureRuntimePermissions();

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B0B10"));
        web.setLongClickable(false);
        web.setOnLongClickListener(v -> true);

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        ws.setMediaPlaybackRequiresUserGesture(false);

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (hasMicPermissionInternal()) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        ensureRuntimePermissions();
                    }
                });
            }
        });

        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void minimize() {
                try {
                    if (!hasOverlayPermissionInternal()) {
                        runOnUiThread(() -> {
                            Toast.makeText(
                                MainActivity.this,
                                "Allow 'Display over other apps' for Wavelord Transcriber, then tap Minimize again.",
                                Toast.LENGTH_LONG
                            ).show();
                            try {
                                Intent p = new Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:" + getPackageName())
                                );
                                startActivity(p);
                            } catch (Exception ignored) {}
                        });
                        return;
                    }
                    try { stopService(new Intent(MainActivity.this, FloatingBuddy.class)); } catch (Exception ignored) {}
                    try { Thread.sleep(120); } catch (Exception ignored) {}
                    Intent i = new Intent(MainActivity.this, FloatingBuddy.class);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(i);
                    } else {
                        startService(i);
                    }
                } catch (Exception e) {
                    runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "Could not start floating Wave Buddy: " + e.getMessage(),
                        Toast.LENGTH_LONG
                    ).show());
                    return;
                }
                runOnUiThread(() -> {
                    try { finish(); } catch (Exception ignored) {}
                });
            }

            @JavascriptInterface public void expand() {}
            @JavascriptInterface public boolean hasOverlayPermission() { return hasOverlayPermissionInternal(); }
            @JavascriptInterface public boolean hasMicPermission() { return hasMicPermissionInternal(); }

            @JavascriptInterface
            public void requestMicPermission() {
                runOnUiThread(() -> ensureRuntimePermissions());
            }

            @JavascriptInterface
            public void requestOverlayPermission() {
                if (hasOverlayPermissionInternal()) return;
                runOnUiThread(() -> {
                    Toast.makeText(
                        MainActivity.this,
                        "Enable 'Display over other apps' for floating Wave Buddy.",
                        Toast.LENGTH_LONG
                    ).show();
                    try {
                        Intent p = new Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:" + getPackageName())
                        );
                        startActivity(p);
                    } catch (Exception ignored) {}
                });
            }

            @JavascriptInterface public void speak(String t) { doSpeak(t); }
            @JavascriptInterface public void testVoice() { doSpeak("Hello! Wave Buddy is ready to listen and transcribe."); }

            @JavascriptInterface
            public void exit() {
                try { doSpeak("See you soon."); } catch (Exception ignored) {}
                runOnUiThread(() -> {
                    try { stopService(new Intent(MainActivity.this, FloatingBuddy.class)); } catch (Exception ignored) {}
                    finish();
                });
            }

            @JavascriptInterface public void setWindowSize(int w, int h) {}
            @JavascriptInterface public void moveWindow(int dx, int dy) {}
            @JavascriptInterface public void setChatOpen(boolean open) {}
            @JavascriptInterface public void setMiniChatOpen(boolean open) {}
        }, "AndroidMini");

        web.setWebViewClient(new WebViewClient());
        setContentView(web);
        web.loadUrl("file:///android_asset/public/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_PERMISSIONS && pendingWebPermission != null) {
            if (hasMicPermissionInternal()) {
                pendingWebPermission.grant(pendingWebPermission.getResources());
            } else {
                pendingWebPermission.deny();
            }
            pendingWebPermission = null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Exception ignored) {}
        try { if (web != null) web.destroy(); } catch (Exception ignored) {}
    }

    @Override
    public void onBackPressed() {
        try {
            web.evaluateJavascript("if(document.body.classList.contains('mini')){document.body.classList.remove('mini');}", null);
        } catch (Exception ignored) {}
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }
}
