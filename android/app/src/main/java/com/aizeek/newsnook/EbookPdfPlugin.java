package com.aizeek.newsnook;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.UUID;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "EbookPdf")
public final class EbookPdfPlugin extends Plugin {
    private static final long MAX_PDF_BYTES = 256L * 1024 * 1024;
    private static final Pattern ID = Pattern.compile("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Messenger inbox = new Messenger(new Handler(Looper.getMainLooper(), this::receive));
    private final HashMap<Integer, Job> jobs = new HashMap<>();
    private final HashMap<String, File> outputs = new HashMap<>();
    private Messenger worker;
    private boolean bound;
    private boolean cleaned;
    private int sequence;
    private record Job(int id, PluginCall call, File source, File output) {}

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            worker = new Messenger(binder);
            for (Job job : new ArrayList<>(jobs.values())) send(job);
        }
        @Override public void onServiceDisconnected(ComponentName name) { failAll(); }
        @Override public void onBindingDied(ComponentName name) { failAll(); }
        @Override public void onNullBinding(ComponentName name) { failAll(); }
    };

    @PluginMethod public void render(PluginCall call) {
        main.post(() -> {
            String id = call.getString("source", "");
            if (!ID.matcher(id).matches() || jobs.size() >= 4) {
                call.reject("原版渲染任务不可用。"); return;
            }
            try {
                File root = new File(getContext().getCacheDir(), "ebook-native-pdf");
                if (!cleaned) {
                    cleaned = true;
                    long cutoff = System.currentTimeMillis() - 12L * 60 * 60 * 1000;
                    File[] stale = root.listFiles(file -> (file.getName().endsWith(".pdf") || file.getName().startsWith("raster-"))
                        && file.lastModified() < cutoff);
                    if (stale != null) for (File file : stale) file.delete();
                }
                File source = new File(root, id + ".pdf");
                if (!source.isFile() || source.length() > MAX_PDF_BYTES ||
                    !root.getCanonicalFile().equals(source.getCanonicalFile().getParentFile())) {
                    call.reject("本机 PDF 暂存文件不可用。"); return;
                }
                File output = File.createTempFile("raster-", ".png", root);
                Job job = new Job(++sequence, call, source, output);
                jobs.put(job.id(), job);
                main.postDelayed(() -> { if (jobs.containsKey(job.id())) failAll(); }, 10_000);
                if (worker != null) send(job);
                else if (!bound) {
                    bound = getContext().bindService(new Intent(getContext(), EbookPdfRenderService.class),
                        connection, Context.BIND_AUTO_CREATE);
                    if (!bound) failAll();
                }
            } catch (Exception e) { call.reject("无法启动 Android PDF 渲染。"); }
        });
    }

    private void send(Job job) {
        try (ParcelFileDescriptor input = ParcelFileDescriptor.open(job.source(), ParcelFileDescriptor.MODE_READ_ONLY);
             ParcelFileDescriptor output = ParcelFileDescriptor.open(job.output(),
                 ParcelFileDescriptor.MODE_WRITE_ONLY | ParcelFileDescriptor.MODE_TRUNCATE)) {
            Message message = Message.obtain(null, 1);
            message.arg1 = job.id();
            message.replyTo = inbox;
            message.getData().putParcelable("input", input);
            message.getData().putParcelable("output", output);
            message.getData().putInt("index", job.call().getInt("index", 0));
            message.getData().putInt("width", job.call().getInt("width", 700));
            message.getData().putInt("height", job.call().getInt("height", 1000));
            worker.send(message);
        } catch (Exception e) { reject(job); }
    }

    private boolean receive(Message reply) {
        Job job = jobs.remove(reply.arg1);
        if (job == null) return true;
        if (reply.getData().getBoolean("failed") || job.output().length() == 0) {
            reject(job); return true;
        }
        String key = UUID.randomUUID().toString();
        outputs.put(key, job.output());
        main.postDelayed(() -> {
            File file = outputs.remove(key);
            if (file != null) file.delete();
        }, 30_000);
        job.call().resolve(new JSObject().put("token", key).put("uri", Uri.fromFile(job.output()).toString()));
        return true;
    }

    @PluginMethod public void release(PluginCall call) {
        main.post(() -> {
            File file = outputs.remove(call.getString("token", ""));
            if (file != null) file.delete();
            call.resolve();
        });
    }

    private void reject(Job job) {
        jobs.remove(job.id());
        job.output().delete();
        job.call().reject("Android 原版渲染未完成。");
    }

    private void failAll() {
        worker = null;
        if (bound) { bound = false; getContext().unbindService(connection); }
        for (Job job : new ArrayList<>(jobs.values())) reject(job);
    }

    @Override protected void handleOnDestroy() {
        main.post(() -> {
            failAll();
            for (File output : outputs.values()) output.delete();
            outputs.clear();
        });
        super.handleOnDestroy();
    }
}
