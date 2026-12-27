package app.inviteall.mobile;

import android.graphics.Bitmap;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class LinkCover {
    private static final int HEAD = 256 * 1024, IMAGE = 5 * 1024 * 1024;

    static JSONObject fetch(JSONObject request) {
        JSONObject result = new JSONObject();
        HttpsURLConnection connection = null;
        try {
            result.put("id", request.getString("id"));
            boolean image = request.optBoolean("image");
            URL url = new URL(request.getString("url"));
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                    url.getPort() != -1 || !url.getHost().matches("[a-z0-9.-]+\\.[a-z][a-z0-9-]*")) return result;
            for (InetAddress address : InetAddress.getAllByName(url.getHost())) {
                if (address.isAnyLocalAddress() || address.isLoopbackAddress() ||
                    address.isSiteLocalAddress() || address.isLinkLocalAddress() ||
                    address.isMulticastAddress() || (address.getAddress()[0] & 0xfe) == 0xfc
                    && address instanceof Inet6Address) return result;
            }
            connection = (HttpsURLConnection)url.openConnection();
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("Accept", image ? "image/*" : "text/html,application/xhtml+xml");
            int code = connection.getResponseCode();
            if (code >= 300 && code < 400) return result.put("redirect", connection.getHeaderField("Location"));
            if (code != 200 || (image && connection.getContentLengthLong() > IMAGE)) return result;
            int limit = image ? IMAGE + 1 : HEAD;
            long deadline = android.os.SystemClock.elapsedRealtime() + 8000;
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[16384];
                while (bytes.size() < limit) {
                    if (android.os.SystemClock.elapsedRealtime() > deadline) return result;
                    int count = input.read(buffer, 0, Math.min(buffer.length, limit - bytes.size()));
                    if (count < 0) break;
                    bytes.write(buffer, 0, count);
                }
                byte[] data = bytes.toByteArray();
                if (!image) result.put("data", new String(data, StandardCharsets.UTF_8));
                else if (data.length <= IMAGE) result.put("data", thumbnail(data));
            }
        } catch (Exception ignored) {
            // Missing artwork never prevents an invitation from being saved.
        } finally {
            if (connection != null) connection.disconnect();
        }
        return result;
    }

    private static String thumbnail(byte[] data) throws IOException {
        android.graphics.ImageDecoder.Source source =
            android.graphics.ImageDecoder.createSource(java.nio.ByteBuffer.wrap(data));
        Bitmap bitmap = android.graphics.ImageDecoder.decodeBitmap(source, (decoder, info, src) -> {
            int w = info.getSize().getWidth(), h = info.getSize().getHeight();
            if ((long)w * h > 50000000) throw new IllegalArgumentException();
            double scale = Math.min(1, 1000.0 / Math.max(w, h));
            decoder.setTargetSize(Math.max(1, (int)(w * scale)), Math.max(1, (int)(h * scale)));
            decoder.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE);
        });
        try (ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 80, output)) return null;
            return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
        } finally { bitmap.recycle(); }
    }
}
