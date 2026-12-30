package br.teku.editor;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static long lastCrash = -10000;

    @Override
    public void onCreate(Bundle state) {
        registerPlugin(TekuNative.class);
        // a compilação de testes permite inspeção; a de lançamento não
        WebView.setWebContentsDebuggingEnabled(BuildConfig.INSPECT);
        super.onCreate(state);
        WebView view = getBridge().getWebView();
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        // se o motor que desenha a tela cair (falta de memória, por exemplo), abre de novo em vez de fechar o aplicativo
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView web, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                if (now - lastCrash < 10000) return false;
                lastCrash = now;
                recreate();
                return true;
            }
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                view.evaluateJavascript("window.tekuBack ? window.tekuBack() : false", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
            }
        });
        fullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) fullscreen();
    }

    private void fullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }
}
