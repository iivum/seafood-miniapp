package com.seafood.bff.admin;

import com.seafood.shared.error.DomainException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AdminUploadControllerTest {
    private static final int LIMIT = 5 * 1024 * 1024;

    private MockMultipartFile image(int size) {
        return new MockMultipartFile("files", "image.png", "image/png", new byte[size]);
    }

    @Test
    void acceptsFiveMegabytesAndRejectsOneByteOver(@TempDir Path root) {
        var controller = new AdminUploadController(root.toString());
        var uploaded = controller.upload(new MultipartFile[]{image(LIMIT)}).getBody();
        assertThat(uploaded.files()).singleElement().satisfies(file -> {
            assertThat(file.size()).isEqualTo(LIMIT);
            assertThat(file.url()).startsWith("/api/static/uploads/").endsWith(".png");
        });
        assertThatThrownBy(() -> controller.upload(new MultipartFile[]{image(LIMIT + 1)}))
                .isInstanceOf(MaxUploadSizeExceededException.class);
    }

    @Test
    void invalidSecondFileDoesNotLeaveAnOrphan(@TempDir Path root) throws Exception {
        var controller = new AdminUploadController(root.toString());
        var bad = new MockMultipartFile("files", "text.txt", "text/plain", new byte[20]);
        assertThatThrownBy(() -> controller.upload(new MultipartFile[]{image(10), bad}))
                .isInstanceOf(DomainException.class);
        try (var files = Files.walk(root)) {
            assertThat(files.filter(Files::isRegularFile)).isEmpty();
        }
    }

    @Test
    void partialWriteFailureCleansTheCurrentBatchOnly(@TempDir Path root) throws Exception {
        var controller = new AdminUploadController(root.toString());
        var original = Files.writeString(root.resolve("existing.png"), "existing");
        var bad = new MockMultipartFile("files", "bad.png", "image/png", new byte[10]) {
            @Override public void transferTo(Path dest) throws IOException {
                Files.writeString(dest, "partial");
                throw new IOException("写入失败");
            }
        };
        assertThatThrownBy(() -> controller.upload(new MultipartFile[]{image(10), bad}))
                .isInstanceOf(IllegalStateException.class);
        try (var files = Files.walk(root)) {
            assertThat(files.filter(Files::isRegularFile)).containsExactly(original);
        }
    }
}
