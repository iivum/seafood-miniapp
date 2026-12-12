package com.seafood.user.api;

import com.seafood.shared.security.JwtTokenProvider;
import com.seafood.shared.security.AdminCsrf;
import com.seafood.shared.security.UserPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.access.prepost.PreAuthorize;
import com.seafood.user.api.dto.AdminLoginRequest;
import com.seafood.user.api.dto.TokenResponse;
import com.seafood.user.application.AuthService;
import com.seafood.user.application.LoginLockoutService;
import com.seafood.user.application.TokenRevocationService;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;

/** 管理界面使用短期 HttpOnly 会话。脚本只获取账户摘要和请求校验值。 */
@RestController
@RequestMapping("/api/admin/auth")
public class AdminCookieAuthController {

    private static final String ADMIN_COOKIE = "seafood_admin_token";
    private static final int COOKIE_MAX_AGE_SECONDS = 900; // 15 min
    private static final SecureRandom RNG = new SecureRandom();

    private final AuthService auth;
    private final TokenRevocationService revocation;
    private final JwtTokenProvider tokens;
    private final LoginLockoutService lockout;

    /** 部署在 HTTPS 时设 true;dev 本机 HTTP 下设 false 让浏览器保留 cookie。 */
    @Value("${admin.cookie.secure:false}")
    private boolean cookieSecure;

    // 默认只绑定当前主机。开发服务器通过同源代理访问后台接口。
    @Value("${admin.cookie.domain:}")
    private String cookieDomain;

    public AdminCookieAuthController(AuthService auth,
                                     TokenRevocationService revocation,
                                     JwtTokenProvider tokens,
                                     LoginLockoutService lockout) {
        this.auth = auth;
        this.revocation = revocation;
        this.tokens = tokens;
        this.lockout = lockout;
    }

    @Value("${admin.bootstrap.username:admin}")
    private String adminUsername;

    @GetMapping("/session")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Map<String, String>> session(@AuthenticationPrincipal UserPrincipal principal) {
        String username = "admin-bootstrap".equals(principal.getId()) ? adminUsername : principal.getId();
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("username", username, "role", principal.getRole().name()));
    }

    // ----- POST /api/admin/auth/cookie-login -----

    /** 成功返回 204 并设置 HttpOnly Cookie，前端随后读取会话摘要。 */
    @PostMapping("/cookie-login")
    public ResponseEntity<?> cookieLogin(@Valid @RequestBody AdminLoginRequest req,
                                          HttpServletRequest httpReq,
                                          HttpServletResponse httpRes) {
        String ip = httpReq.getRemoteAddr();
        var state = lockout.getLockoutState(ip, req.username());
        if (state.locked()) return lockedResponse(state);

        try {
            TokenResponse body = auth.adminLogin(req, ip);
            lockout.recordSuccess(ip, req.username());
            writeAdminCookie(httpRes, body.accessToken());
            return ResponseEntity.noContent().build();
        } catch (com.seafood.shared.error.DomainException invalidCredentials) {
            if (lockout.recordFailure(ip, req.username())) {
                var updated = lockout.getLockoutState(ip, req.username());
                if (updated.locked()) return lockedResponse(updated);
            }
            return ResponseEntity.status(401)
                    .body(Map.of("code", "INVALID_CREDENTIALS", "message", "用户名或密码错误"));
        }
    }

    private ResponseEntity<?> lockedResponse(LoginLockoutService.LockoutState state) {
        // 已经经过的等待时间不能在刷新或换浏览器后重新计入。
        boolean ipLocked = "IP".equals(state.scope());
        int seconds = state.until() == null ? 1
                : Math.max(1, (int) Math.ceil((state.until().toEpochMilli() - Instant.now().toEpochMilli()) / 1000.0));
        return ResponseEntity.status(ipLocked ? 429 : 423)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(seconds))
                .body(Map.of(
                        "code", ipLocked ? "AUTH_LOCKED" : "ACCOUNT_LOCKED",
                        "message", ipLocked ? "登录尝试次数过多，请稍后重试" : "账户已被锁定，请稍后重试",
                        "retryAfterSeconds", seconds));
    }

    /**
     * sprint-1-closure 2.6 — 查询锁状态(只读,公开)。前端在登录页 mount 时
     * 调一次,看是否需要进入倒计时。
     */
    @GetMapping("/login-lock")
    public Map<String, Object> loginLock(
            @RequestParam(required = false) String phone,
            @RequestParam(required = false) String ip) {
        LoginLockoutService.LockoutState s = lockout.getLockoutState(ip, phone);
        return Map.of(
                "locked", s.locked(),
                "until", s.until() == null ? "" : s.until().toString(),
                "scope", s.scope());
    }

    // ----- POST /api/admin/auth/logout -----

    /**
     * 登出:从 cookie 读 access JWT,parse jti,revoke;清 cookie。
     * <p>无 cookie / cookie 失效也返 204(幂等)— 安全日志记录原因即可。
     */
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest httpReq, HttpServletResponse httpRes) {
        String token = readAdminCookie(httpReq);
        if (token != null) {
            try {
                Claims claims = tokens.parseAdmin(token);
                String jti = claims.getId();
                String userId = claims.getSubject();
                Instant exp = claims.getExpiration() == null ? null : claims.getExpiration().toInstant();
                if (jti != null) {
                    revocation.revoke(jti, userId, exp);
                }
            } catch (JwtException ignored) {
                // cookie 里的 token 已失效/伪造 — 不再 revoke,只清 cookie 让浏览器丢弃
            }
        }
        clearAdminCookie(httpRes);
        return ResponseEntity.noContent().build();
    }

    // ----- GET /api/admin/auth/csrf -----

    @GetMapping("/csrf")
    public ResponseEntity<Map<String, String>> csrf(HttpServletRequest request) {
        String session = readAdminCookie(request);
        String token;
        if (session == null) {
            byte[] bytes = new byte[16];
            RNG.nextBytes(bytes);
            token = HexFormat.of().formatHex(bytes);
        } else {
            token = AdminCsrf.forSession(session);
        }
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("csrfToken", token));
    }

    // ----- helpers -----

    private void writeAdminCookie(HttpServletResponse res, String token) {
        ResponseCookieBuilder b = ResponseCookieBuilder.start(ADMIN_COOKIE, token)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/")
                .maxAge(COOKIE_MAX_AGE_SECONDS);
        if (cookieDomain != null && !cookieDomain.isEmpty()) b.domain(cookieDomain);
        res.addHeader(HttpHeaders.SET_COOKIE, b.build());
    }

    private void clearAdminCookie(HttpServletResponse res) {
        ResponseCookieBuilder b = ResponseCookieBuilder.start(ADMIN_COOKIE, "")
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/")
                .maxAge(0);
        if (cookieDomain != null && !cookieDomain.isEmpty()) b.domain(cookieDomain);
        res.addHeader(HttpHeaders.SET_COOKIE, b.build());
    }

    private String readAdminCookie(HttpServletRequest req) {
        Cookie[] cookies = req.getCookies();
        if (cookies == null) return null;
        for (Cookie c : cookies) {
            if (ADMIN_COOKIE.equals(c.getName())) {
                return c.getValue();
            }
        }
        return null;
    }

    /**
     * 极简 Cookie 序列化器 — 避免引入 spring-boot-starter 的 ResponseCookie(本仓 4.0.6
     * 的 ResponseCookie 在 native-image 下有反射问题,见 PR review #15;
     * 手写 + path/httpOnly/secure/sameSite/maxAge 5 个 attr 已覆盖 spec 全部要求)。
     */
    private static final class ResponseCookieBuilder {
        private final String name;
        private final String value;
        private boolean httpOnly;
        private boolean secure;
        private String sameSite;
        private String path;
        private String domain;
        private int maxAge;

        private ResponseCookieBuilder(String name, String value) {
            this.name = name;
            this.value = value;
        }

        static ResponseCookieBuilder start(String name, String value) {
            return new ResponseCookieBuilder(name, value);
        }

        ResponseCookieBuilder httpOnly(boolean v) { this.httpOnly = v; return this; }
        ResponseCookieBuilder secure(boolean v) { this.secure = v; return this; }
        ResponseCookieBuilder sameSite(String v) { this.sameSite = v; return this; }
        ResponseCookieBuilder path(String v) { this.path = v; return this; }
        ResponseCookieBuilder domain(String v) { this.domain = v; return this; }
        ResponseCookieBuilder maxAge(int v) { this.maxAge = v; return this; }

        String build() {
            StringBuilder sb = new StringBuilder(name).append('=').append(value);
            if (path != null) sb.append("; Path=").append(path);
            if (httpOnly) sb.append("; HttpOnly");
            if (secure) sb.append("; Secure");
            if (sameSite != null) sb.append("; SameSite=").append(sameSite);
            if (domain != null) sb.append("; Domain=").append(domain);
            if (maxAge > 0 || maxAge == 0) sb.append("; Max-Age=").append(maxAge);
            return sb.toString();
        }
    }
}
