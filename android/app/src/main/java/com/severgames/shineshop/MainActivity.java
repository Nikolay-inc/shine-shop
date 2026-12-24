package com.severgames.shineshop;

import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Shine Shop on Android.
 *
 * - The native Sentry starts before the web view, to catch the crashes of the start too.
 * - Edge-to-edge on every version (Android 15+ demands it): the web view is moved inside, clear of the system bars, the
 *   camera cutout and the keyboard, so env(safe-area-inset-*) of the game is 0 here. Under the bars is the window's
 *   background, the game's own dark green.
 * - The system font size does not change the layout: textZoom 100 (docs/PLAN.md, the sizes of src/ui/typo.ts).
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        NativeSentry.start(this);
        super.onCreate(savedInstanceState);
        // after super.onCreate, where Capacitor sets the theme without a title
        edgeToEdge();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.getSettings().setTextZoom(100);
        applyInsets(webView);
    }

    /** Light icons on transparent bars; the transparency itself is in the theme (AppTheme.NoActionBar). */
    private void edgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
    }

    /** Margins of the web view: with edge-to-edge adjustResize does nothing by itself. */
    private static void applyInsets(View webView) {
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int bottom = Math.max(bars.bottom, windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom);
            ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            if (m.leftMargin != bars.left || m.topMargin != bars.top || m.rightMargin != bars.right || m.bottomMargin != bottom) {
                m.setMargins(bars.left, bars.top, bars.right, bottom);
                v.setLayoutParams(m);
            }
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
