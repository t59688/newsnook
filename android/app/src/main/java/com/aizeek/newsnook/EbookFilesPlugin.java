package com.aizeek.newsnook;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.SystemClock;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.DocumentsContract;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "EbookFiles", permissions = {
    @Permission(alias = "legacyBooks", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
})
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
    private record Entry(Uri uri, String name, long sizeLimit, EbookSharedWalker.Root root, File path) {}
    private record ScanTicket(String id, CancellationSignal stop) {}
    private final AtomicReference<ScanTicket> activeScan = new AtomicReference<>();

    private boolean begin(PluginCall call) {
        String id = call.getString("scanId", "");
        if (id.isEmpty() || id.length() > 64) { call.reject("扫描请求无效。"); return false; }
        ScanTicket prior = activeScan.getAndSet(new ScanTicket(id, new CancellationSignal()));
        if (prior != null) prior.stop.cancel();
        return true;
    }

    private ScanTicket ticket(PluginCall call) {
        ScanTicket ticket = activeScan.get();
        return ticket != null && ticket.id.equals(call.getString("scanId", "")) ? ticket : null;
    }

    private void finish(ScanTicket ticket) { if (ticket != null) activeScan.compareAndSet(ticket, null); }

    private void abort(ScanTicket ticket, PluginCall call) {
        finish(ticket);
        call.resolve(new JSObject().put("canceled", true));
    }

    private final class ScanProgress {
        private final ScanTicket ticket;
        private final long started = SystemClock.elapsedRealtime();
        private long published = started;
        private int folders, visited, matches;
        ScanProgress(ScanTicket ticket) { this.ticket = ticket; }
        void folder() { folders++; publish(false); }
        void entry() { visited++; if ((visited & 31) == 0) publish(false); }
        void match() { matches++; }
        JSObject snapshot() { return new JSObject().put("scanId", ticket.id).put("folders", folders)
            .put("visited", visited).put("found", matches).put("elapsedMs", SystemClock.elapsedRealtime() - started); }
        void publish(boolean immediate) {
            long now = SystemClock.elapsedRealtime();
            if (activeScan.get() == ticket && !ticket.stop.isCanceled() && (immediate || now - published >= 125)) {
                published = now;
                notifyListeners("scanProgress", snapshot());
            }
        }
    }

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<String, Entry> selectedFiles = new HashMap<>();
    private final Map<String, File> stagedFiles = new HashMap<>();
    private String selection;
    private Uri selectedTree;

    private boolean sharedAllowed() {
        if (!BuildConfig.EBOOK_SHARED_SCAN) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return Environment.isExternalStorageManager();
        if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q && !Environment.isExternalStorageLegacy()) return false;
        return getPermissionState("legacyBooks") == PermissionState.GRANTED;
    }

    private boolean sharedSupported() {
        return BuildConfig.EBOOK_SHARED_SCAN &&
            (Build.VERSION.SDK_INT != Build.VERSION_CODES.Q || Environment.isExternalStorageLegacy());
    }

    @PluginMethod public void sharedStatus(PluginCall call) {
        call.resolve(new JSObject().put("state", !sharedSupported() ? "unavailable" : sharedAllowed() ? "ready" : "permission"));
    }

    @PluginMethod public void scanShared(PluginCall call) {
        if (!sharedSupported()) { call.resolve(new JSObject().put("unavailable", true)); return; }
        if (!begin(call)) return;
        if (sharedAllowed()) { startSharedScan(call); return; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.fromParts("package", getContext().getPackageName(), null));
            try { startActivityForResult(call, intent, "sharedPermissionResult"); }
            catch (Exception ignored) { finish(ticket(call)); call.resolve(new JSObject().put("unavailable", true)); }
        } else if (getPermissionState("legacyBooks") == PermissionState.DENIED) {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getContext().getPackageName(), null));
            try { startActivityForResult(call, intent, "sharedPermissionResult"); }
            catch (Exception ignored) { finish(ticket(call)); call.resolve(new JSObject().put("denied", true)); }
        } else {
            requestPermissionForAlias("legacyBooks", call, "legacyPermissionResult");
        }
    }

    @ActivityCallback private void sharedPermissionResult(PluginCall call, ActivityResult ignored) {
        if (call != null) afterSharedPermission(call);
    }

    @PermissionCallback private void legacyPermissionResult(PluginCall call) {
        if (call != null) afterSharedPermission(call);
    }

    private void afterSharedPermission(PluginCall call) {
        // Settings often returns RESULT_CANCELED even when the permission switch is on.
        if (sharedAllowed()) startSharedScan(call);
        else { finish(ticket(call)); call.resolve(new JSObject().put("denied", true)); }
    }

    @PluginMethod public void cancelScan(PluginCall call) {
        ScanTicket ticket = ticket(call);
        if (ticket != null) ticket.stop.cancel();
        call.resolve();
    }

    @PluginMethod public void forgetSelection(PluginCall call) {
        String scope = call.getString("selection", "");
        io.execute(() -> {
            if (scope.equals(selection)) { selectedFiles.clear(); selection = null; selectedTree = null; }
            call.resolve();
        });
    }

    private void startSharedScan(PluginCall call) {
        ScanTicket ticket = ticket(call);
        if (ticket == null) { abort(null, call); return; }
        io.execute(() -> {
            if (ticket.stop.isCanceled()) { abort(ticket, call); return; }
            Map<String, Entry> discovered = new HashMap<>();
            JSArray found = new JSArray();
            ScanProgress progress = new ScanProgress(ticket);
            try {
                if (!sharedAllowed()) { call.resolve(new JSObject().put("denied", true)); return; }
                progress.publish(true);
                boolean truncated = EbookSharedWalker.walk(sharedRoots(), 100_000, 32, Build.VERSION.SDK_INT >= 26,
                    ticket.stop::isCanceled, name -> sizeLimit(name) > 0, (root, file, folder) -> {
                        long cap = sizeLimit(file.getName());
                        if (cap == 0) return true;
                        String key = String.valueOf(found.length());
                        long bytes = file.length();
                        boolean available = bytes > 0 && bytes <= cap && file.canRead();
                        if (available) discovered.put(key, new Entry(null, file.getName(), cap, root, file));
                        found.put(new JSObject().put("key", key).put("name", file.getName()).put("path", folder)
                            .put("bytes", bytes).put("available", available));
                        progress.match();
                        return found.length() < MAX_FILES;
                    }, progress::folder, progress::entry);
                if (ticket.stop.isCanceled() || !sharedAllowed()) {
                    abort(ticket, call);
                } else {
                    publishSelection(discovered, null);
                    call.resolve(new JSObject().put("selection", selection).put("entries", found).put("truncated", truncated)
                        .put("progress", progress.snapshot()));
                }
            } catch (Exception error) {
                if (ticket.stop.isCanceled()) abort(ticket, call);
                else call.reject("无法扫描共享存储。可以改用文件选择器或选择文件夹。");
            } finally { finish(ticket); }
        });
    }

    @SuppressWarnings("deprecation")
    private List<EbookSharedWalker.Root> sharedRoots() throws IOException {
        List<EbookSharedWalker.Root> roots = new ArrayList<>();
        HashSet<File> seen = new HashSet<>();
        File primary = Environment.getExternalStorageDirectory().getCanonicalFile();
        if (primary.isDirectory() && primary.canRead() && seen.add(primary)) {
            roots.add(new EbookSharedWalker.Root(primary, "内部共享存储"));
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            StorageManager storage = getContext().getSystemService(StorageManager.class);
            if (storage != null) for (StorageVolume volume : storage.getStorageVolumes()) {
                File dir = volume.getDirectory();
                if (dir == null) continue;
                dir = dir.getCanonicalFile();
                if (dir.isDirectory() && dir.canRead() && seen.add(dir))
                    roots.add(new EbookSharedWalker.Root(dir, volume.getDescription(getContext())));
            }
        } else {
            for (File appDirectory : getContext().getExternalFilesDirs(null)) {
                if (appDirectory == null) continue;
                File dir = appDirectory.getCanonicalFile();
                for (File parent = dir; parent != null; parent = parent.getParentFile()) {
                    if (!parent.getName().equals("Android")) continue;
                    File volume = parent.getParentFile();
                    if (volume != null && volume.canRead() && seen.add(volume))
                        roots.add(new EbookSharedWalker.Root(volume, "可移动存储"));
                    break;
                }
            }
        }
        return roots;
    }

    @PluginMethod public void chooseFolder(PluginCall call) {
        if (!begin(call)) return;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "folderResult");
        } catch (Exception e) {
            finish(ticket(call));
            call.reject("此设备没有可用的系统文件选择器。");
        }
    }

    @ActivityCallback private void folderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null ||
            result.getData().getData() == null) {
            abort(ticket(call), call);
            return;
        }
        ScanTicket ticket = ticket(call);
        if (ticket == null) { abort(null, call); return; }
        Uri tree = result.getData().getData();
        io.execute(() -> scan(call, tree, ticket));
    }

    @PluginMethod public void rescanFolder(PluginCall call) {
        if (!begin(call)) return;
        ScanTicket ticket = ticket(call);
        String scope = call.getString("selection", "");
        io.execute(() -> {
            if (ticket == null || ticket.stop.isCanceled()) { abort(ticket, call); return; }
            if (!scope.equals(selection) || selectedTree == null) {
                finish(ticket); call.resolve(new JSObject().put("unavailable", true)); return;
            }
            scan(call, selectedTree, ticket);
        });
    }

    private void scan(PluginCall call, Uri tree, ScanTicket ticket) {
        if (ticket.stop.isCanceled()) { abort(ticket, call); return; }
        Map<String, Entry> discovered = new HashMap<>();
        ScanProgress progress = new ScanProgress(ticket);
        progress.publish(true);
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String treeId = DocumentsContract.getTreeDocumentId(tree);
            ArrayDeque<Directory> todo = new ArrayDeque<>();
            HashSet<String> seen = new HashSet<>();
            todo.add(new Directory(treeId, "", 0));
            JSArray found = new JSArray();
            int visited = 0;
            boolean truncated = false;
            while (!ticket.stop.isCanceled() && !todo.isEmpty() && found.length() < MAX_FILES && visited < MAX_VISITS) {
                Directory dir = todo.removeFirst();
                if (!seen.add(dir.id())) continue;
                progress.folder();
                Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir.id());
                try (Cursor rows = resolver.query(children, COLUMNS, null, null, null, ticket.stop)) {
                    if (rows == null) continue;
                    while (!ticket.stop.isCanceled() && found.length() < MAX_FILES && visited < MAX_VISITS && rows.moveToNext()) {
                        visited++;progress.entry();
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
                        if (available) discovered.put(key, new Entry(DocumentsContract.buildDocumentUriUsingTree(tree, id), name, cap, null, null));
                        found.put(new JSObject().put("key", key).put("name", name).put("path", dir.path())
                            .put("bytes", bytes).put("available", available));
                        progress.match();
                    }
                }
            }
            if (ticket.stop.isCanceled()) { abort(ticket, call); return; }
            publishSelection(discovered, tree);
            call.resolve(new JSObject().put("selection", selection).put("entries", found)
                .put("progress", progress.snapshot())
                .put("truncated", truncated || !todo.isEmpty() || visited >= MAX_VISITS || found.length() >= MAX_FILES));
        } catch (Exception e) {
            if (ticket.stop.isCanceled()) abort(ticket, call);
            else call.reject("无法扫描所选文件夹。请检查访问授权后重试。");
        } finally { finish(ticket); }
    }

    // The previous valid scope remains usable when a refresh is canceled or fails.
    private void publishSelection(Map<String, Entry> discovered, Uri tree) {
        selectedFiles.clear();
        selectedFiles.putAll(discovered);
        selectedTree = tree;
        selection = UUID.randomUUID().toString();
    }

    @PluginMethod public void stage(PluginCall call) {
        String scope = call.getString("selection", ""), key = call.getString("key", "");
        io.execute(() -> {
            Entry entry = scope.equals(selection) ? selectedFiles.get(key) : null;
            if (entry == null) { call.reject("选择已过期。请重新扫描。"); return; }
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
                try (InputStream in = openEntry(entry);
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

    private InputStream openEntry(Entry entry) throws IOException {
        if (entry.path == null) return getContext().getContentResolver().openInputStream(entry.uri);
        if (!sharedAllowed() || !EbookSharedWalker.within(entry.root, entry.path, Build.VERSION.SDK_INT >= 26) || !entry.path.isFile())
            throw new IOException("Unavailable shared book");
        return new FileInputStream(entry.path);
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
        ScanTicket ticket = activeScan.getAndSet(null);
        if (ticket != null) ticket.stop.cancel();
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
