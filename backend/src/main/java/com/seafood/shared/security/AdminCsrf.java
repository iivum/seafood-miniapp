package com.seafood.shared.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** 同源管理界面通过 JSON 获取当前 HttpOnly 会话的校验值，不能由跨站表单提交。 */
public final class AdminCsrf {
    private AdminCsrf() {}

    public static String forSession(String token) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(("seafood-admin-csrf:" + token).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(bytes, 0, 16);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public static boolean matches(String token, String header) {
        return header != null && MessageDigest.isEqual(
                forSession(token).getBytes(StandardCharsets.US_ASCII), header.getBytes(StandardCharsets.US_ASCII));
    }
}
