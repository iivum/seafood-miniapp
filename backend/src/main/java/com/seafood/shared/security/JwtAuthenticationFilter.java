package com.seafood.shared.security;

import com.seafood.shared.error.ErrorResponse;
import com.seafood.user.application.TokenRevocationService;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;

/**
 * 解析 Authorization: Bearer &lt;token&gt;,按 URL 前缀选 user / admin 密钥,把 UserPrincipal 写入 SecurityContext。
 *
 * <p>本 filter 只做"有 token 就解析",不做"无 token 就 401":
 * <ul>
 *   <li>无 token → 放行,SecurityConfig + @PreAuthorize 决定 401/403</li>
 *   <li>有 token 但无效 → 清除 SecurityContext 后放行(同样由后续层拒绝)</li>
 * </ul>
 * 这样公共读端点(/api/products 等)匿名可访问,写端点和管理端点由授权层拦截。
 *
 * <p>Sprint 2 §3.5 — 解析成功后追加撤销检查:若 {@code jti} 在
 * {@link TokenRevocationService#isRevoked(String, String)} 中命中,直接写
 * HTTP 401 + {@code code=TOKEN_REVOKED} body,<em>不</em>再走下游 ——
 * revoked token 一律就地拒绝,即便签名 + exp 都有效。
 */
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String BEARER = "Bearer ";
    private final JwtTokenProvider tokens;
    private final TokenRevocationService revocations;
    private final ObjectMapper objectMapper;

    public JwtAuthenticationFilter(JwtTokenProvider tokens,
                                   TokenRevocationService revocations,
                                   ObjectMapper objectMapper) {
        this.tokens = tokens;
        this.revocations = revocations;
        this.objectMapper = objectMapper;
    }

    /** admin cookie 名(由 AdminCookieAuthController.writeAdminCookie 设置) */
    private static final String ADMIN_COOKIE = "seafood_admin_token";

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {

        // sprint-1-closure 2.x + 验证发现:admin-ui 走 httpOnly cookie,filter 必须能读
        // 否则登录后 dashboard 拿 403。原实现只读 Authorization header。
        // 登录不复用旧会话。轮换或撤销过的 Cookie 不应阻塞重新登录。
        if (req.getRequestURI().equals("/api/admin/auth/cookie-login")) {
            chain.doFilter(req, res);
            return;
        }
        String bearer = bearerToken(req);
        String token = bearer != null ? bearer : adminCookie(req);
        if (token == null || token.isEmpty()) {
            chain.doFilter(req, res);
            return;
        }

        Claims claims;
        try {
            claims = isAdminPath(req.getRequestURI())
                    ? tokens.parseAdmin(token)
                    : tokens.parseUser(token);
        } catch (JwtException e) {
            // 无效 token:不留 SecurityContext,授权层会拒绝
            SecurityContextHolder.clearContext();
            chain.doFilter(req, res);
            return;
        }

        String userId = claims.getSubject();
        String roleStr = claims.get("role", String.class);
        if (userId == null || roleStr == null) {
            chain.doFilter(req, res);
            return;
        }

        // Sprint 2 §3.5 — 撤销检查
        String jti = claims.getId();
        if (jti != null && revocations.isRevoked(jti, userId)) {
            writeRevoked(res);
            return;
        }

        if (bearer == null && !java.util.Set.of("GET", "HEAD", "OPTIONS").contains(req.getMethod())
                && !AdminCsrf.matches(token, req.getHeader("X-CSRF-Token"))) {
            res.setStatus(HttpStatus.FORBIDDEN.value());
            res.setContentType(MediaType.APPLICATION_JSON_VALUE);
            objectMapper.writeValue(res.getOutputStream(),
                    new ErrorResponse("CSRF_TOKEN_MISMATCH", "页面已过期，请刷新后重试", null));
            return;
        }
        Role role = Role.valueOf(roleStr);
        UserPrincipal principal = new UserPrincipal(userId, role);
        var auth = new UsernamePasswordAuthenticationToken(
                principal, null, principal.getAuthorities());
        SecurityContextHolder.getContext().setAuthentication(auth);
        chain.doFilter(req, res);
    }

    private static boolean isAdminPath(String uri) {
        // PR review I6:集中到 {@link AdminPathMatcher},两 filter 共享。
        return AdminPathMatcher.isAdminPath(uri);
    }

    /**
     * 提取 token:优先 Authorization: Bearer,其次 admin path 读 seafood_admin_token cookie。
     * cookie 仅在 admin 路径读(user 端目前无 cookie auth,只 Bearer)。
     */
    private String bearerToken(HttpServletRequest req) {
        String header = req.getHeader("Authorization");
        if (header != null && header.startsWith(BEARER)) {
            String t = header.substring(BEARER.length()).trim();
            if (!t.isEmpty()) return t;
        }
        return null;
    }

    private String adminCookie(HttpServletRequest req) {
        if (isAdminPath(req.getRequestURI())) {
            if (req.getCookies() != null) {
                for (jakarta.servlet.http.Cookie c : req.getCookies()) {
                    if (ADMIN_COOKIE.equals(c.getName())) {
                        String v = c.getValue();
                        if (v != null && !v.isEmpty()) return v;
                    }
                }
            }
        }
        return null;
    }

    /** 撤销 token 的 401 响应;与 {@link AdminRateLimitFilter} 同样的"filter 内直写"模式。 */
    private void writeRevoked(HttpServletResponse res) throws IOException {
        res.setStatus(HttpStatus.UNAUTHORIZED.value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        ErrorResponse body = new ErrorResponse(
                "TOKEN_REVOKED",
                "Token has been revoked; please log in again",
                null);
        objectMapper.writeValue(res.getOutputStream(), body);
    }
}
