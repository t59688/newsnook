package com.aizeek.newsnook;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "EbookFiles")
public final class EbookFilesPlugin extends Plugin {
    private static final int MAX_FILES = 1200, MAX_VISITS = 22000, MAX_DEPTH = 24;
    private static final long MIB = 1024L * 1024L;
    private static final String[] COLUMNS = {
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE
    };
    private record Directory(String id, String path, int depth) {}
    private record Entry(Uri uri, String name, long sizeLimit) {}

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<String, Entry> selectedFiles = new HashMap<>();
    private final Map<String, File> stagedFiles = new HashMap<>();
    private String selection;

    @PluginMethod public void chooseFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "folderResult");
        } catch (Exception e) {
            call.reject("此设备没有可用的系统文件选择器。");
        }
    }

    @ActivityCallback private void folderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null ||
            result.getData().getData() == null) {
            call.resolve(new JSObject().put("canceled", true));
            return;
        }
        Uri tree = result.getData().getData();
        io.execute(() -> scan(call, tree));
    }

    private void scan(PluginCall call, Uri tree) {
        selectedFiles.clear();
        selection = UUID.randomUUID().toString();
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String treeId = DocumentsContract.getTreeDocumentId(tree);
            ArrayDeque<Directory> todo = new ArrayDeque<>();
            HashSet<String> seen = new HashSet<>();
            todo.add(new Directory(treeId, "", 0));
            JSArray found = new JSArray();
            int visited = 0;
            boolean truncated = false;
            while (!todo.isEmpty() && found.length() < MAX_FILES && visited < MAX_VISITS) {
                Directory dir = todo.removeFirst();
                if (!seen.add(dir.id())) continue;
                Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir.id());
                try (Cursor rows = resolver.query(children, COLUMNS, null, null, null)) {
                    if (rows == null) continue;
                    while (found.length() < MAX_FILES && visited < MAX_VISITS && rows.moveToNext()) {
                        visited++;
                        String id = rows.getString(0), name = rows.getString(1);
                        if (id == null || name == null || name.trim().isEmpty()) continue;
                        if (DocumentsContract.Document.MIME_TYPE_DIR.equals(rows.getString(2))) {
                            if (dir.depth() < MAX_DEPTH && todo.size() < MAX_VISITS) {
                                todo.addLast(new Directory(id, dir.path() + displayName(name) + "/", dir.depth() + 1));
                            } else truncated = true;
                            continue;
                        }
                        long cap = sizeLimit(name);
                        if (cap == 0) continue;
                        long bytes = rows.isNull(3) ? 0 : rows.getLong(3);
                        String key = String.valueOf(found.length());
                        boolean available = bytes <= cap;
                        if (available) selectedFiles.put(key, new Entry(DocumentsContract.buildDocumentUriUsingTree(tree, id), name, cap));
                        found.put(new JSObject().put("key", key).put("name", name).put("path", dir.path())
                            .put("bytes", bytes).put("available", available));
                    }
                }
            }
            call.resolve(new JSObject().put("selection", selection).put("entries", found)
                .put("truncated", truncated || !todo.isEmpty() || visited >= MAX_VISITS || found.length() >= MAX_FILES));
        } catch (Exception e) {
            selectedFiles.clear();
            call.reject("无法扫描所选文件夹。请检查访问授权后重试。");
        }
    }

    @PluginMethod public void stage(PluginCall call) {
        String scope = call.getString("selection", ""), key = call.getString("key", "");
        io.execute(() -> {
            Entry entry = scope.equals(selection) ? selectedFiles.get(key) : null;
            if (entry == null) { call.reject("选择已过期。请重新扫描文件夹。"); return; }
            File target = null;
            try {
                File privateCache = new File(getContext().getCacheDir(), "ebook-staging");
                if (!privateCache.isDirectory() && !privateCache.mkdirs()) throw new IOException();
                // Leftover temporary files are only ever created by this plugin.
                File[] leftovers = privateCache.listFiles(file -> file.getName().startsWith("book-")
                    && file.getName().endsWith(".tmp") && file.lastModified() < System.currentTimeMillis() - 3600000);
                if (leftovers != null) for (File file : leftovers) file.delete();
                if (stagedFiles.size() >= 3) throw new IOException();
                target = File.createTempFile("book-", ".tmp", privateCache);
                try (InputStream in = getContext().getContentResolver().openInputStream(entry.uri());
                     FileOutputStream out = new FileOutputStream(target)) {
                    if (in == null) throw new IOException();
                    byte[] buffer = new byte[65536];
                    long size = 0;
                    int count;
                    while ((count = in.read(buffer)) != -1) {
                        size += count;
                        if (size > entry.sizeLimit()) throw new IOException("size");
                        out.write(buffer, 0, count);
                    }
                }
                String token = UUID.randomUUID().toString();
                stagedFiles.put(token, target);
                call.resolve(new JSObject().put("token", token).put("uri", Uri.fromFile(target).toString()).put("name", entry.name()));
            } catch (IOException | SecurityException e) {
                if (target != null) target.delete();
                call.reject("无法暂存所选图书，文件可能移走、过大或权限已失效。");
            }
        });
    }

    @PluginMethod public void discard(PluginCall call) {
        String token = call.getString("token", "");
        io.execute(() -> {
            File file = stagedFiles.remove(token);
            if (file != null) file.delete();
            call.resolve();
        });
    }

    @Override protected void handleOnDestroy() {
        io.execute(() -> {
            for (File file : stagedFiles.values()) file.delete();
            stagedFiles.clear();
            selectedFiles.clear();
        });
        io.shutdown();
        super.handleOnDestroy();
    }

    private static String displayName(String name) { return name.replace('/', '_').replace('\\', '_'); }

    static long sizeLimit(String name) {
        String n = name.trim().toLowerCase(Locale.ROOT);
        if (n.endsWith(".epub")) return 128*MIB;
        if (n.endsWith(".pdf")) return 256*MIB;
        if (n.endsWith(".txt")) return 24*MIB;
        if (n.endsWith(".md") || n.endsWith(".markdown")) return 16*MIB;
        return 0;
    }
}
