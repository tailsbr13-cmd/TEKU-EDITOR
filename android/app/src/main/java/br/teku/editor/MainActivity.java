package br.teku.editor;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(TekuNative.class);
        // a compilação de testes permite inspeção; a de lançamento não
        WebView.setWebContentsDebuggingEnabled(BuildConfig.INSPECT);
        super.onCreate(state);
        WebView view = getBridge().getWebView();
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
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
