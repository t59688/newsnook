package com.aizeek.newsnook;

import java.io.File;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public final class EbookSharedWalkerTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    @Test public void seesOnlySupportedPublicFilesAndHonorsCancellation() throws Exception {
        File root = tmp.newFolder("shared").getCanonicalFile();
        File regular = new File(root, "Books"); assertTrue(regular.mkdir());
        File disabled = new File(root, "Android"); assertTrue(disabled.mkdir());
        File media = new File(disabled, "media"); assertTrue(media.mkdir());
        assertTrue(new File(media, "public.pdf").createNewFile());
        File hidden = new File(root, ".sync"); assertTrue(hidden.mkdir());
        assertTrue(new File(regular, "book.pdf").createNewFile());
        assertTrue(new File(regular, "music.mp3").createNewFile());
        assertTrue(new File(disabled, "private.pdf").createNewFile());
        assertTrue(new File(hidden, "hidden.pdf").createNewFile());
        File outside = tmp.newFile("outside.pdf");
        var volume = new EbookSharedWalker.Root(root, "Storage");
        assertFalse(EbookSharedWalker.within(volume, new File(disabled, "private.pdf"), true));
        assertFalse(EbookSharedWalker.within(volume, outside, true));
        File link = new File(regular, "redirect.pdf");
        try {
            Files.createSymbolicLink(link.toPath(), outside.toPath());
            assertFalse(EbookSharedWalker.within(volume, link, true));
            Files.delete(link.toPath());
        } catch (UnsupportedOperationException | java.io.IOException deniedOnThisHost) {
            // The outside-root and private-directory assertions above apply on all hosts.
        }

        for (boolean stream : new boolean[] { false, true }) {
            List<String> results = new ArrayList<>();
            assertFalse(EbookSharedWalker.walk(List.of(volume), 80, 5, stream, () -> false,
                name -> name.endsWith(".pdf"), (ignored, file, path) -> results.add(path + "/" + file.getName())));
            assertEquals(List.of("Storage/Android/media/public.pdf", "Storage/Books/book.pdf"), results);
            assertTrue(EbookSharedWalker.walk(List.of(volume), 1, 5, stream, () -> false,
                name -> true, (ignored, file, path) -> true));
            assertFalse(EbookSharedWalker.walk(List.of(volume), 80, 5, stream, () -> true,
                name -> true, (ignored, file, path) -> { fail("canceled scan must not visit files"); return true; }));
        }
    }
}
