package com.aizeek.newsnook;

import android.util.Base64;
import android.graphics.BitmapFactory;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Anonymous, bounded public-page metadata and raster thumbnail retrieval. */
@CapacitorPlugin(name = "PublicPreview")
public final class PublicPreviewPlugin extends Plugin {
    private static final int HEAD_LIMIT = 96 * 1024, IMAGE_LIMIT = 768 * 1024, MAX_REDIRECTS = 4;
    private static final long TIMEOUT_MS = 8000;
    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();
    private volatile long syntheticDnsUntil;
    private volatile boolean syntheticDns;

    private static boolean syntheticAddress(InetAddress address) {
        byte[] b = address.getAddress();
        return b.length == 4 && (b[0] & 255) == 198 && ((b[1] & 255) == 18 || (b[1] & 255) == 19);
    }

    /**
     * Some user-installed VPN/DNS proxies (Clash Fake-IP) intentionally return
     * local synthetic route identifiers for every public hostname. A single
     * untrusted domain returning 198.18/15 is insufficient to enable this.
     * Require two independent, known public DNS names to resolve exclusively
     * to the synthetic range. In that confirmed mode only HTTPS is permitted
     * to use those routes; ordinary TLS certificate checks remain mandatory.
     * Explicit numeric addresses and other private ranges remain rejected.
     */
    private boolean confirmedSyntheticDns() {
        long now = android.os.SystemClock.elapsedRealtime();
        if (now < syntheticDnsUntil) return syntheticDns;
        synchronized (this) {
            if (now < syntheticDnsUntil) return syntheticDns;
            boolean confirmed = true;
            for (String host : new String[]{"example.com", "www.iana.org"}) {
                try {
                    java.util.List<InetAddress> addresses = Dns.SYSTEM.lookup(host);
                    if (addresses.isEmpty() || addresses.stream().anyMatch(a -> !syntheticAddress(a))) {
                        confirmed = false; break;
                    }
                } catch (UnknownHostException ignored) { confirmed = false; break; }
            }
            syntheticDns = confirmed;
            syntheticDnsUntil = android.os.SystemClock.elapsedRealtime() + 60_000;
            return confirmed;
        }
    }

    // Separate anonymous pools, including strict HTTP versus certificate-
    // authenticated HTTPS. Never share an authenticated app connection pool.
    private OkHttpClient buildClient(boolean allowSyntheticTls) {
        return new OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY).cookieJar(CookieJar.NO_COOKIES)
            .dns(hostname -> {
                java.util.List<InetAddress> addresses = Dns.SYSTEM.lookup(hostname);
                if (!addresses.isEmpty() && addresses.stream().allMatch(PublicPreviewPlugin::publicAddress)) return addresses;
                if (allowSyntheticTls && !addresses.isEmpty() && addresses.stream().allMatch(PublicPreviewPlugin::syntheticAddress)
                    && confirmedSyntheticDns()) return addresses;
                throw new UnknownHostException("Non-public preview destination");
            })
            .followRedirects(false).followSslRedirects(false)
            .connectTimeout(4, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS)
            .callTimeout(8, TimeUnit.SECONDS).build();
    }
    private final OkHttpClient publicClient = buildClient(false);
    private final OkHttpClient tlsClient = buildClient(true);

    static boolean publicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
            || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] b = address.getAddress();
        if (b.length == 4) {
            int a = b[0] & 255, c = b[1] & 255, d = b[2] & 255;
            return a != 0 && a < 224 && a != 10 && a != 127
                && !(a == 100 && c >= 64 && c <= 127)
                && !(a == 169 && c == 254) && !(a == 172 && c >= 16 && c <= 31)
                && !(a == 192 && (c == 168 || (c == 0 && (d == 0 || d == 2)) || (c == 88 && d == 99)))
                && !(a == 198 && (c == 18 || c == 19 || (c == 51 && d == 100)))
                && !(a == 203 && c == 0 && d == 113);
        }
        if (b.length == 16) {
            int a = b[0] & 255, c = b[1] & 255, d = b[2] & 255, e = b[3] & 255;
            // Only globally-routable unicast; exclude transition and documentation prefixes.
            return (a & 0xe0) == 0x20 && !(a == 0x20 && c == 0x02)
                && !(a == 0x20 && c == 0x01 && ((d == 0 && e == 0) || (d == 0x0d && e == 0xb8)));
        }
        return false;
    }

    static boolean publicUrl(HttpUrl url) {
        if (url == null || (!url.scheme().equals("https") && !url.scheme().equals("http"))
            || !url.username().isEmpty() || !url.password().isEmpty()
            || (url.scheme().equals("https") ? url.port() != 443 : url.port() != 80)) return false;
        String host = url.host().toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (!host.contains(".") || host.contains(":") || host.matches("[0-9.]+")
            || host.matches(".*\\.(localhost|local|lan|home|internal|test|invalid|example|onion)$")) return false;
        for (String key : url.queryParameterNames()) {
            if (key.toLowerCase(Locale.ROOT).matches(".*(token|secret|password|credential|signature|session|authorization|api[_-]?key|access[_-]?key|auth[_-]?code).*")) return false;
        }
        return !url.encodedPath().toLowerCase(Locale.ROOT)
            .matches(".*/(login|logout|oauth|authorize|password-reset|reset-password|invite|activation)(/.*)?$");
    }

    @PluginMethod public void request(PluginCall call) {
        String id = call.getString("requestId", "");
        String url = call.getString("url", "");
        String kind = call.getString("kind", "");
        HttpUrl parsed = url == null ? null : HttpUrl.parse(url);
        if (id == null || !id.matches("[a-zA-Z0-9-]{1,100}") || !publicUrl(parsed)
            || !("page".equals(kind) || "image".equals(kind)) || jobs.size() >= 32) {
            call.resolve(new JSObject()); return;
        }
        Job job = new Job(id, call, kind);
        if (jobs.putIfAbsent(id, job) != null) { call.resolve(new JSObject()); return; }
        job.start(parsed, 0);
    }

    @PluginMethod public void cancel(PluginCall call) {
        String id = call.getString("requestId", "");
        Job job = jobs.get(id);
        if (job != null) job.finish(new JSObject(), true);
        call.resolve();
    }

    private final class Job {
        final String id, kind;
        final PluginCall pluginCall;
        final long deadline = android.os.SystemClock.elapsedRealtime() + TIMEOUT_MS;
        private Call network;
        private boolean done;
        Job(String id, PluginCall pluginCall, String kind) { this.id = id; this.pluginCall = pluginCall; this.kind = kind; }

        void finish(JSObject result, boolean cancel) {
            Call pending;
            synchronized (this) { if (done) return; done = true; pending = network; }
            if (cancel && pending != null) pending.cancel();
            jobs.remove(id, this);
            pluginCall.resolve(result);
        }

        void start(HttpUrl url, int hops) {
            long remaining = deadline - android.os.SystemClock.elapsedRealtime();
            if (remaining <= 0 || hops > MAX_REDIRECTS || !publicUrl(url)) {
                finish(new JSObject(), false); return;
            }
            Request request = new Request.Builder().url(url).header("Accept",
                kind.equals("page") ? "text/html,application/xhtml+xml;q=0.9" : "image/avif,image/webp,image/png,image/jpeg,image/gif").get().build();
            Call next = (url.isHttps() ? tlsClient : publicClient).newCall(request);
            next.timeout().timeout(remaining, TimeUnit.MILLISECONDS);
            synchronized (this) { if (done) return; network = next; }
            next.enqueue(new Callback() {
                @Override public void onFailure(Call call, IOException error) { finish(new JSObject(), false); }
                @Override public void onResponse(Call call, Response response) {
                    HttpUrl redirect = null;
                    try (Response resource = response) {
                        int status = resource.code();
                        if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                            String location = resource.header("Location");
                            redirect = location == null ? null : url.resolve(location);
                            if (redirect == null || !publicUrl(redirect)) { finish(new JSObject(), false); return; }
                        } else {
                            ResponseBody body = resource.body();
                            String type = resource.header("Content-Type", "").toLowerCase(Locale.ROOT);
                            boolean page = kind.equals("page");
                            if (!resource.isSuccessful() || body == null || (page
                                ? !type.matches("^(text/html|application/xhtml\\+xml)(;.*)?$")
                                : !type.matches("^image/(jpeg|png|webp|avif|gif)(;.*)?$"))) {
                                finish(new JSObject(), false); return;
                            }
                            int cap = page ? HEAD_LIMIT : IMAGE_LIMIT;
                            if (!page && body.contentLength() > cap) { finish(new JSObject(), false); return; }
                            try (InputStream input = body.byteStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                                byte[] buffer = new byte[8192];
                                int available = page ? cap : cap + 1;
                                while (available > 0) {
                                    int count = input.read(buffer, 0, Math.min(available, buffer.length));
                                    if (count < 0) break;
                                    bytes.write(buffer, 0, count); available -= count;
                                }
                                if (bytes.size() == 0 || (!page && bytes.size() > cap)) { finish(new JSObject(), false); return; }
                                byte[] bodyBytes = bytes.toByteArray();
                                if (!page) {
                                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                                    bounds.inJustDecodeBounds = true;
                                    BitmapFactory.decodeByteArray(bodyBytes, 0, bodyBytes.length, bounds);
                                    if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth > 4096
                                        || bounds.outHeight > 4096 || (long) bounds.outWidth * bounds.outHeight > 8_000_000L) {
                                        finish(new JSObject(), false); return;
                                    }
                                }
                                JSObject result = new JSObject().put("data", Base64.encodeToString(bodyBytes, Base64.NO_WRAP))
                                    .put("contentType", resource.header("Content-Type", ""))
                                    .put("finalUrl", url.toString());
                                finish(result, false);
                            }
                            return;
                        }
                    } catch (IOException | RuntimeException error) { finish(new JSObject(), false); return; }
                    start(redirect, hops + 1);
                }
            });
        }
    }

    @Override protected void handleOnDestroy() {
        for (Job job : jobs.values()) job.finish(new JSObject(), true);
        super.handleOnDestroy();
    }
}
