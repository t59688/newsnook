package com.aizeek.newsnook;

import java.io.File;
import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Collections;
import java.util.Iterator;
import java.util.HashSet;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;

/** Metadata-only traversal: storage roots are chosen by Android, never by WebView input. */
final class EbookSharedWalker {
    record Root(File directory, String label) {}
    private record Directory(Root root, File file, String path, int depth) {}
    interface TakeFile { boolean accept(Root root, File file, String path); }

    private EbookSharedWalker() {}

    static boolean walk(List<Root> roots, int maxVisits, int maxDepth, boolean stream,
                        BooleanSupplier canceled, Predicate<String> knownType, TakeFile files) {
        return walk(roots, maxVisits, maxDepth, stream, canceled, knownType, files, () -> {}, () -> {});
    }

    static boolean walk(List<Root> roots, int maxVisits, int maxDepth, boolean stream,
                        BooleanSupplier canceled, Predicate<String> knownType, TakeFile files,
                        Runnable onDirectory, Runnable onEntry) {
        ArrayDeque<Directory> queue = new ArrayDeque<>();
        for (Root root : roots) {
            queue.add(new Directory(root, root.directory, root.label, 0));
            // This one subtree is public shared storage; avoid enumerating Android/data or obb.
            File media = new File(root.directory, "Android/media");
            if (media.isDirectory() && within(root, media, stream))
                queue.add(new Directory(root, media, root.label + "/Android/media", 2));
        }
        int visited = 0;
        boolean truncated = false;
        HashSet<File> seen = new HashSet<>();
        while (!queue.isEmpty() && !canceled.getAsBoolean()) {
            Directory dir = queue.removeFirst();
            if (!seen.add(dir.file)) continue;
            onDirectory.run();
            // On Android 8+, consume directory entries lazily so large directories cannot allocate an unbounded array.
            try (Children children = open(dir.file, stream)) {
                while (children.iterator.hasNext()) {
                    if (canceled.getAsBoolean()) return truncated;
                    File child = children.iterator.next();
                    if (++visited > maxVisits) return true;
                    onEntry.run();
                    String name = child.getName();
                    if (name.startsWith(".") || dir.depth == 0 && name.equalsIgnoreCase("Android")) continue;
                    if (child.isDirectory()) {
                        if (!within(dir.root, child, stream)) continue;
                        if (dir.depth < maxDepth) queue.addLast(new Directory(dir.root, child, dir.path + "/" + name, dir.depth + 1));
                        else truncated = true;
                    } else if (knownType.test(name) && child.isFile() && within(dir.root, child, stream)
                        && !files.accept(dir.root, child, dir.path)) return true;
                }
            } catch (IOException | SecurityException ignored) {
                // A disappearing or inaccessible directory must not abort the shared-volume scan.
            }
        }
        return truncated;
    }

    private record Children(Iterator<File> iterator, Close closeHandle) implements AutoCloseable {
        @Override public void close() throws IOException { closeHandle.run(); }
    }
    private interface Close { void run() throws IOException; }
    private static Children open(File dir, boolean stream) throws IOException {
        if (!stream) {
            File[] files = dir.listFiles();
            return new Children(files == null ? Collections.<File>emptyList().iterator() : Arrays.asList(files).iterator(), () -> {});
        }
        return Nio.open(dir);
    }
    // Isolate API 26 java.nio symbols for the API 24–25 fallback.
    private static final class Nio {
        static File resolve(File file) throws IOException { return file.toPath().toRealPath().toFile(); }
        static Children open(File dir) throws IOException {
            DirectoryStream<Path> list = Files.newDirectoryStream(dir.toPath());
            Iterator<Path> paths = list.iterator();
            return new Children(new Iterator<>() {
                @Override public boolean hasNext() {
                    try { return paths.hasNext(); }
                    catch (java.nio.file.DirectoryIteratorException ignored) { return false; }
                }
                @Override public File next() { return paths.next().toFile(); }
            }, list::close);
        }
    }

    /** Recheck before import; skip links and the Android tree even after permission is granted. */
    static boolean within(Root root, File child, boolean stream) {
        try {
            File absolute = child.getAbsoluteFile(), real = stream ? Nio.resolve(child) : child.getCanonicalFile();
            String prefix = root.directory.getPath() + File.separator;
            if (!absolute.equals(real) || !real.getPath().startsWith(prefix)) return false;
            String relative = real.getPath().substring(prefix.length());
            int end = relative.indexOf(File.separatorChar);
            if (!(end < 0 ? relative : relative.substring(0, end)).equalsIgnoreCase("Android")) return true;
            if (end < 0) return false;
            String subtree = relative.substring(end + 1);
            int next = subtree.indexOf(File.separatorChar);
            return (next < 0 ? subtree : subtree.substring(0, next)).equalsIgnoreCase("media");
        } catch (IOException | SecurityException ignored) { return false; }
    }
}
