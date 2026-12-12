package com.seafood.user.api;

import com.seafood.shared.error.DomainException;
import com.seafood.shared.security.JwtProperties;
import com.seafood.shared.security.JwtTokenProvider;
import com.seafood.shared.security.Role;
import com.seafood.user.api.dto.AdminLoginRequest;
import com.seafood.user.api.dto.TokenResponse;
import com.seafood.user.application.AuthService;
import com.seafood.user.application.LoginLockoutService;
import com.seafood.user.application.LoginLockoutService.LockoutState;
import com.seafood.user.application.TokenRevocationService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 路线图 2.12:AdminCookieAuthController 三端点契约。
 *
 * <p>三组断言(plain JUnit + Mockito,与 {@link AuthControllerLogoutTest} 同款):
 * <ol>
 *   <li>cookieLogin:204 + Set-Cookie 头存在 + 走 AuthService.adminLogin</li>
 *   <li>logout:204 + 读 cookie → revoke jti;无 cookie 也 204(幂等)</li>
 *   <li>csrf:200 + 32 hex 字符 token</li>
 * </ol>
 */
class AdminCookieAuthControllerTest {

    private final AuthService auth = mock(AuthService.class);
    private final TokenRevocationService revocations = mock(TokenRevocationService.class);
    private final LoginLockoutService lockout = mock(LoginLockoutService.class);
    private JwtTokenProvider tokens;
    private AdminCookieAuthController controller;

    @org.junit.jupiter.api.BeforeEach
    void setUp() {
        JwtProperties p = new JwtProperties();
        p.setSecret("user-secret-at-least-32-bytes-long-123");
        p.setAdminSecret("admin-secret-at-least-32-bytes-4567");
        p.setAccessTokenTtl(java.time.Duration.ofMinutes(15));
        p.setRefreshTokenTtl(java.time.Duration.ofDays(1));
        tokens = new JwtTokenProvider(p);
        tokens.init();
        // sprint-1-closure 2.4:默认 IP/account 未锁
        when(lockout.getLockoutState(anyString(), anyString()))
                .thenReturn(new LockoutState(false, null, "NONE"));
        controller = new AdminCookieAuthController(auth, revocations, tokens, lockout);
    }

    @Test
    void cookieLogin_setsCookieAndReturns204() {
        AdminLoginRequest req = new AdminLoginRequest("admin", "secret");
        JwtTokenProvider.IssuedToken access = tokens.issueAdminAccessToken("admin-bootstrap", Role.ADMIN);
        when(auth.adminLogin(req, "127.0.0.1")).thenReturn(
                new TokenResponse(access.token(), "refresh-stub", Instant.now(), Instant.now(), "ADMIN"));

        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/cookie-login");
        httpReq.setRemoteAddr("127.0.0.1");
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<?> resp = controller.cookieLogin(req, httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        String setCookie = httpRes.getHeader(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).isNotNull();
        assertThat(setCookie).contains("seafood_admin_token=");
        assertThat(setCookie).contains("HttpOnly");
        assertThat(setCookie).contains("Path=/");
        assertThat(setCookie).contains("Max-Age=900");
        assertThat(setCookie).contains("SameSite=Lax");
    }

    @Test
    void logout_withValidCookie_invokesRevokeAndClearsCookie() {
        JwtTokenProvider.IssuedToken issued = tokens.issueAdminAccessToken("admin-bootstrap", Role.ADMIN);

        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/logout");
        httpReq.setCookies(new jakarta.servlet.http.Cookie("seafood_admin_token", issued.token()));
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<Void> resp = controller.logout(httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        verify(revocations).revoke(eq(issued.jti()), eq("admin-bootstrap"), any(Instant.class));
        String setCookie = httpRes.getHeader(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).contains("Max-Age=0");
    }

    @Test
    void logout_withoutCookie_isNoopAndReturns204() {
        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/logout");
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<Void> resp = controller.logout(httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        verify(revocations, never()).revoke(any(), any(), any());
        // 仍清 cookie(防御性 — 浏览器可能残留)
        assertThat(httpRes.getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");
    }

    @Test
    void logout_withInvalidCookieToken_stillReturns204() {
        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/logout");
        httpReq.setCookies(new jakarta.servlet.http.Cookie("seafood_admin_token", "garbage-not-a-jwt"));
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<Void> resp = controller.logout(httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        verify(revocations, never()).revoke(any(), any(), any());
    }

    @Test
    void csrf_returns32HexChars() {
        ResponseEntity<java.util.Map<String, String>> resp = controller.csrf(new MockHttpServletRequest());
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        String csrfToken = resp.getBody().get("csrfToken");
        assertThat(csrfToken).isNotNull();
        assertThat(csrfToken).hasSize(32);
        assertThat(csrfToken).matches("[0-9a-f]{32}");
    }

    @Test
    void badPasswordReturns401ThenTheFailureAtThresholdReturns429() {
        var request = new AdminLoginRequest("admin", "wrong");
        var http = new MockHttpServletRequest("POST", "/api/admin/auth/cookie-login");
        http.setRemoteAddr("127.0.0.1");
        var response = new MockHttpServletResponse();
        var unlocked = new LockoutState(false, null, "NONE");
        when(auth.adminLogin(request, "127.0.0.1")).thenThrow(new DomainException("用户名或密码错误"));
        when(lockout.recordFailure("127.0.0.1", "admin")).thenReturn(false, true);
        when(lockout.getLockoutState("127.0.0.1", "admin")).thenReturn(unlocked, unlocked,
                new LockoutState(true, Instant.now().plusSeconds(35), "IP"));

        assertThat(controller.cookieLogin(request, http, response).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        var blocked = controller.cookieLogin(request, http, response);
        assertThat(blocked.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(Integer.parseInt(blocked.getHeaders().getFirst("Retry-After"))).isBetween(1, 35);
        assertThat(response.getHeader(HttpHeaders.SET_COOKIE)).isNull();
    }

    @Test
    void cookieLogin_ipLocked_returns429WithRetryAfter() {
        when(lockout.getLockoutState(anyString(), anyString()))
                .thenReturn(new LockoutState(true, Instant.now().plusSeconds(900), "IP"));
        AdminLoginRequest req = new AdminLoginRequest("admin", "secret");
        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/cookie-login");
        httpReq.setRemoteAddr("10.20.30.40");
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<?> resp = controller.cookieLogin(req, httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(resp.getHeaders().getFirst("Retry-After")).isEqualTo("900");
        assertThat(resp.getBody()).isInstanceOf(java.util.Map.class);
        @SuppressWarnings("unchecked")
        java.util.Map<String, Object> body = (java.util.Map<String, Object>) resp.getBody();
        assertThat(body.get("code")).isEqualTo("AUTH_LOCKED");
        assertThat(body.get("retryAfterSeconds")).isEqualTo(900);
        // 不应调 auth(短路)
        verify(auth, never()).adminLogin(any(), anyString());
    }

    @Test
    void cookieLogin_accountLocked_returns423Shape() {
        when(lockout.getLockoutState(anyString(), anyString()))
                .thenReturn(new LockoutState(true, Instant.now().plusSeconds(73), "ACCOUNT"));
        AdminLoginRequest req = new AdminLoginRequest("admin", "secret");
        MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/admin/auth/cookie-login");
        httpReq.setRemoteAddr("10.20.30.40");
        MockHttpServletResponse httpRes = new MockHttpServletResponse();

        ResponseEntity<?> resp = controller.cookieLogin(req, httpReq, httpRes);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.LOCKED);
        assertThat(resp.getBody()).isInstanceOf(java.util.Map.class);
        @SuppressWarnings("unchecked")
        java.util.Map<String, Object> body = (java.util.Map<String, Object>) resp.getBody();
        assertThat(body.get("code")).isEqualTo("ACCOUNT_LOCKED");
        assertThat((int) body.get("retryAfterSeconds")).isBetween(1, 73);
        assertThat(resp.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo(body.get("retryAfterSeconds").toString());
        verify(auth, never()).adminLogin(any(), anyString());
    }

    @Test
    void loginLock_queryReturnsScopeIpShape() {
        Instant until = Instant.parse("2026-06-16T01:00:00Z");
        when(lockout.getLockoutState(anyString(), anyString()))
                .thenReturn(new com.seafood.user.application.LoginLockoutService.LockoutState(
                        true, until, "IP"));
        java.util.Map<String, Object> resp = controller.loginLock("u1", "10.20.30.40");
        assertThat(resp.get("locked")).isEqualTo(true);
        assertThat(resp.get("scope")).isEqualTo("IP");
        assertThat(resp.get("until").toString()).contains("2026-06-16T01:00:00");
    }

    @Test
    void loginLock_queryReturnsScopeNoneWhenNotLocked() {
        when(lockout.getLockoutState(anyString(), anyString()))
                .thenReturn(new com.seafood.user.application.LoginLockoutService.LockoutState(
                        false, null, "NONE"));
        java.util.Map<String, Object> resp = controller.loginLock("u1", "10.20.30.40");
        assertThat(resp.get("locked")).isEqualTo(false);
        assertThat(resp.get("scope")).isEqualTo("NONE");
        assertThat(resp.get("until")).isEqualTo("");
    }
}
