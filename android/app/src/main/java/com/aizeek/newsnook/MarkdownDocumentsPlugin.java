package com.aizeek.newsnook;

import android.app.Activity;
import android.content.Intent;
import android.content.ContentValues;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Exports a staged Markdown document to shared Downloads, with SAF for legacy Android. */
@CapacitorPlugin(name = "MarkdownDocuments")
public final class MarkdownDocumentsPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private File staged(PluginCall call) throws IOException {
        String token = call.getString("stagedName", "");
        if (!token.matches("newsnook-md-[a-zA-Z0-9-]{1,80}\\.tmp")) throw new IOException("导出文件无效");
        File root = getContext().getCacheDir().getCanonicalFile();
        File file = new File(root, token).getCanonicalFile();
        if (!root.equals(file.getParentFile()) || !file.isFile()) throw new IOException("导出文件已失效，请重试");
        return file;
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("fileName", "");
        if (name.isEmpty() || !name.endsWith(".md") || name.length() > 240
            || name.contains("/") || name.contains("\\") || name.indexOf(0) >= 0) {
            call.reject("Markdown 文件名无效"); return;
        }
        try {
            staged(call);
            // Scoped storage: an app owns a new MediaStore Downloads entry without
            // storage permissions or a document-provider handoff. It is visible
            // to file managers, not just the application's cache.
            if (Build.VERSION.SDK_INT >= 29) {
                io.execute(() -> saveDownload(call, name));
                return;
            }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("text/markdown");
            intent.putExtra(Intent.EXTRA_TITLE, name);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(call, intent, "saveResult");
        } catch (Exception e) { call.reject("无法打开系统保存位置", e); }
    }

    private void saveDownload(PluginCall call, String filename) {
        Uri uri = null;
        boolean published = false;
        try {
            ContentValues entry = new ContentValues();
            entry.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            entry.put(MediaStore.MediaColumns.MIME_TYPE, "text/markdown");
            entry.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/NewsNook");
            entry.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, entry);
            if (uri == null) throw new IOException("无法创建下载文件");
            copyTo(call, uri);
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (getContext().getContentResolver().update(uri, ready, null, null) != 1) {
                throw new IOException("无法确认下载文件");
            }
            published = true;
            call.resolve(new JSObject().put("cancelled", false).put("location", "downloads").put("fileName", displayName(uri, filename)));
        } catch (Exception e) {
            // This URI was inserted by this invocation; only its incomplete row is removed.
            if (!published && uri != null) {
                try { getContext().getContentResolver().delete(uri, null, null); } catch (Exception ignored) {}
            }
            call.reject("无法保存到系统下载目录", e);
        }
    }

    private void copyTo(PluginCall call, Uri uri) throws IOException {
        try (InputStream input = new FileInputStream(staged(call));
             OutputStream output = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (output == null) throw new IOException("无法打开目标文件");
            byte[] buffer = new byte[32768];
            for (int count; (count = input.read(buffer)) != -1;) output.write(buffer, 0, count);
            output.flush();
        }
    }

    private String displayName(Uri uri, String fallback) {
        try (Cursor cursor = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) return cursor.getString(0);
        } catch (Exception ignored) { /* Some providers omit display name. */ }
        return fallback;
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("cancelled", true)); return;
        }
        io.execute(() -> {
            try { copyTo(call, uri); }
            catch (Exception e) { call.reject("保存 Markdown 失败", e); return; }
            call.resolve(new JSObject().put("cancelled", false).put("fileName", displayName(uri, call.getString("fileName", ""))));
        });
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdown();
        super.handleOnDestroy();
    }
}
