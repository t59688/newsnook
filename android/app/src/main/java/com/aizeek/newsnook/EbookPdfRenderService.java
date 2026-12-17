package com.aizeek.newsnook;

import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;

/** Isolated PDFium worker. Receives descriptors, never paths, accounts or network access. */
public final class EbookPdfRenderService extends Service {
    private HandlerThread thread;
    private Messenger mailbox;

    @Override public void onCreate() {
        super.onCreate();
        thread = new HandlerThread("ebook-pdf-raster");
        thread.start();
        mailbox = new Messenger(new Handler(thread.getLooper(), this::render));
    }

    @Override public IBinder onBind(Intent intent) { return mailbox.getBinder(); }

    private boolean render(Message request) {
        Bundle args = request.getData();
        @SuppressWarnings("deprecation") ParcelFileDescriptor input = args.getParcelable("input");
        @SuppressWarnings("deprecation") ParcelFileDescriptor output = args.getParcelable("output");
        Message reply = Message.obtain(null, 1);
        reply.arg1 = request.arg1;
        Bitmap bitmap = null;
        try (ParcelFileDescriptor source = input; ParcelFileDescriptor target = output) {
            if (source == null || target == null) throw new IllegalArgumentException();
            // PdfRenderer takes ownership of a duplicated descriptor.
            try (PdfRenderer renderer = new PdfRenderer(ParcelFileDescriptor.dup(source.getFileDescriptor()));
                 PdfRenderer.Page page = renderer.openPage(args.getInt("index"))) {
                int limitWidth = Math.max(64, Math.min(4096, args.getInt("width")));
                int limitHeight = Math.max(64, Math.min(4096, args.getInt("height")));
                float scale = Math.min((float) limitWidth / page.getWidth(), (float) limitHeight / page.getHeight());
                scale = Math.min(scale, (float) Math.sqrt(2_500_000d / ((double) page.getWidth() * page.getHeight())));
                int width = Math.max(1, Math.round(page.getWidth() * scale));
                int height = Math.max(1, Math.round(page.getHeight() * scale));
                bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(Color.WHITE);
                Matrix matrix = new Matrix();
                matrix.setScale((float) width / page.getWidth(), (float) height / page.getHeight());
                page.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                try (ParcelFileDescriptor.AutoCloseOutputStream out =
                         new ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(target.getFileDescriptor()))) {
                    if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) throw new IllegalStateException();
                }
                reply.getData().putInt("width", width);
                reply.getData().putInt("height", height);
            }
        } catch (Exception | OutOfMemoryError e) {
            reply.getData().putBoolean("failed", true);
        } finally {
            if (bitmap != null) bitmap.recycle();
            try { if (request.replyTo != null) request.replyTo.send(reply); } catch (RemoteException ignored) { }
        }
        return true;
    }

    @Override public void onDestroy() {
        thread.quitSafely();
        super.onDestroy();
    }
}
