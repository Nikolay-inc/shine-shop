package com.severgames.shineshop;

import android.content.Context;
import io.sentry.android.core.SentryAndroid;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * The early start of the native Sentry, before the web view (capacitor.config.json → plugins.ShineShopNative, written by
 * `cap sync`, see capacitor.config.ts). No DSN — no Sentry. Later the game (src/monitoring) starts it again with the
 * full settings and the same DSN.
 */
final class NativeSentry {

    private NativeSentry() {}

    static void start(Context context) {
        try {
            JSONObject cfg = config(context);
            String dsn = cfg != null ? cfg.optString("sentryDsn", "") : "";
            if (!dsn.startsWith("https://")) return;
            String release = cfg.optString("release", "");
            String dist = cfg.optString("dist", "");
            SentryAndroid.init(context, options -> {
                options.setDsn(dsn);
                if (!release.isEmpty()) options.setRelease(release);
                if (!dist.isEmpty()) options.setDist(dist);
                options.setEnvironment(environment(cfg.optString("environment", "")));
                // As in src/monitoring: errors and crashes only, nothing personal.
                options.setSendDefaultPii(false);
                options.setTracesSampleRate(0.0);
                options.setMaxBreadcrumbs(50);
                options.setAnrEnabled(true);
            });
        } catch (Throwable ignored) {
            // Reports are no reason not to start.
        }
    }

    /** Like sentryEnvironment in src/monitoring/rules.ts: a debug build — development, no value — closed-test. */
    static String environment(String value) {
        if (BuildConfig.DEBUG) return "development";
        switch (value) {
            case "development":
            case "testflight":
            case "closed-test":
            case "production":
                return value;
            default:
                return "closed-test";
        }
    }

    private static JSONObject config(Context context) {
        try (InputStream in = context.getAssets().open("capacitor.config.json")) {
            byte[] data = new byte[in.available()];
            int read = 0;
            while (read < data.length) {
                int n = in.read(data, read, data.length - read);
                if (n < 0) break;
                read += n;
            }
            JSONObject json = new JSONObject(new String(data, 0, read, StandardCharsets.UTF_8));
            JSONObject plugins = json.optJSONObject("plugins");
            return plugins != null ? plugins.optJSONObject("ShineShopNative") : null;
        } catch (Exception e) {
            return null;
        }
    }
}
