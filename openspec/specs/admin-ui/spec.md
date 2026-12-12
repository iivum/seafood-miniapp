# Spec: admin-ui

## Purpose

The React 18 and Vite admin UI supports the store operator through the Spring Boot endpoints under `/api/admin/**`.

## Requirements

### Requirement: Admin authentication
The admin UI SHALL authenticate users via `POST /api/admin/auth/cookie-login` using a separate JWT secret from the mini-program, store the resulting access token in an `httpOnly` cookie, and SHALL NOT keep tokens in `localStorage`.

#### Scenario: Successful admin login
- **WHEN** the user submits valid admin credentials on the login form
- **THEN** the backend sets the session cookie and the UI returns to the requested admin route or `/admin/dashboard`

#### Scenario: Failed admin login
- **WHEN** the user submits invalid credentials
- **THEN** the UI shows an inline error message and does not navigate away

#### Scenario: Authenticated API call
- **WHEN** the UI makes any request to `/api/admin/**` after login
- **THEN** the browser automatically attaches the `httpOnly` cookie

#### Scenario: Session restoration and expiration
- **WHEN** the admin page loads
- **THEN** the UI reads the operator summary from `GET /api/admin/auth/session`
- **AND** a rejected or expired session clears the cached operator and query data and redirects to login
- **AND** a cookie-authenticated write includes the current session's CSRF token. A CSRF rejection before business processing allows one retry with a new token

### Requirement: Product management screens
The admin UI SHALL provide list, create, edit, and delete views for products, using the endpoints under `/api/admin/products`.

#### Scenario: Admin opens the product list
- **WHEN** an admin navigates to `/admin/products`
- **THEN** the UI displays a paginated table of products fetched from `GET /api/admin/products/stats` plus `GET /api/admin/products`

#### Scenario: Admin creates a product
- **WHEN** an admin submits the product form with valid fields
- **THEN** the UI calls `POST /api/admin/products` and shows a success toast; the table refreshes

#### Scenario: Admin edits a product
- **WHEN** an admin submits the edit form with changes
- **THEN** the UI calls `PUT /api/admin/products/{id}` and shows a success toast; the table row reflects the new value

#### Scenario: Admin deletes a product
- **WHEN** an admin confirms the delete dialog
- **THEN** the UI calls `DELETE /api/admin/products/{id}` and removes the row; a failure shows an error toast

### Requirement: Order management screens
The admin UI SHALL provide a list of orders and a detail view that includes customer information and expanded line items.

#### Scenario: Admin opens the order list
- **WHEN** an admin navigates to `/admin/orders`
- **THEN** the UI shows a paginated list of orders from `GET /api/admin/orders`

#### Scenario: Admin opens order detail
- **WHEN** an admin clicks an order row
- **THEN** the UI calls `GET /api/admin/orders/{id}/detail` and renders the saved product and delivery details, buyer remark, pricing and available customer information
- **AND** editing the address book does not change the shipping address shown for an existing order

#### Scenario: Simulated amounts and refunds
- **WHEN** an operator views a purchase during simulated payment testing
- **THEN** the admin shell identifies simulated payments and the order shows the amount due, simulated payment or original order amount according to its status
- **AND** pending refund requests and approved refunds show the actual requested or approved amount separately, including partial refunds
- **AND** a rejected refund explains the reason without claiming any money has moved

#### Scenario: Admin ships an order
- **WHEN** an admin clicks "Ship" on a `PAID` order
- **THEN** the UI calls `POST /api/admin/orders/{id}/ship` and reflects the new status

### Requirement: Dashboard
The admin UI SHALL provide a dashboard at `/admin/dashboard` powered by `GET /api/admin/dashboard`.

#### Scenario: Admin opens the dashboard
- **WHEN** an admin navigates to `/admin/dashboard`
- **THEN** the UI renders daily sales and orders, stock alerts, unshipped orders, a seven-day trend, recent orders and top products

#### Scenario: Dashboard loading state
- **WHEN** the dashboard query is in-flight
- **THEN** the UI shows a skeleton placeholder for each card

#### Scenario: Dashboard error state
- **WHEN** the dashboard request fails
- **THEN** the UI shows an error state with a retry button

### Requirement: Route protection
The admin UI SHALL redirect unauthenticated users to the login page and SHALL block any non-admin role from reaching admin routes.

#### Scenario: Unauthenticated user visits a protected route
- **WHEN** an unauthenticated browser navigates to `/admin/products`
- **THEN** the UI redirects to `/admin/login` and remembers the original destination

#### Scenario: Authenticated admin visits login
- **WHEN** an already-authenticated admin navigates to `/admin/login`
- **THEN** the UI redirects to `/admin/dashboard`

### Requirement: Visual baseline
The admin UI SHALL use the shadcn/ui component library and Tailwind CSS, with a design-token file shared with the mini-program to guarantee visual coherence across surfaces.

#### Scenario: Component library is shadcn/ui
- **WHEN** any new view is built
- **THEN** the developer composes it from primitives in `src/components/ui/*` (shadcn) and avoids hand-rolling equivalent markup

#### Scenario: Colors come from tokens
- **WHEN** any element receives a color, spacing, or typography style
- **THEN** the style SHALL reference a token from the shared `tokens.json` rather than a hard-coded value

### Requirement: Admin UI scope is single-seller internal operations
The admin UI SHALL be scoped exclusively to single-seller internal operations. The system MUST NOT implement any of the following external-merchant capabilities: merchant onboarding, multi-tenant seller separation, merchant self-service portal, merchant settlement or revenue splitting, or merchant-facing analytics. The web application requires an authenticated `ADMIN` session. The system MUST reject any JWT carrying a `MERCHANT` role at the filter chain with HTTP 401 `code=AUTH_INVALID_ROLE`.

#### Scenario: No external merchant routes exist
- **WHEN** a developer inspects `admin-ui/src/features/` and `admin-ui/src/routes.tsx` (or equivalent)
- **THEN** there is no route for merchant onboarding, settlement, storefront management, or seller analytics
- **AND** the backend `AdminBffController` exposes no endpoint matching `/api/admin/merchants/**` or `/api/admin/sellers/**`

#### Scenario: MERCHANT role JWT rejected
- **WHEN** a JWT carrying `role: "MERCHANT"` is presented at any `/api/admin/**` endpoint
- **THEN** the request is rejected with HTTP 401 and `code: "AUTH_INVALID_ROLE"`

---

### Requirement: Admin UI consumes OKLch token system
The admin UI MUST consume the `tokens.tailwind.ts` file generated by the same build step as the mini-program's `tokens.wxss`, ensuring visual parity between the two surfaces. The admin UI MUST NOT introduce any new hardcoded hex color values in JSX or CSS outside of the `tokens.tailwind.ts` source.

#### Scenario: Tailwind theme extends tokens
- **WHEN** a developer inspects `admin-ui/tailwind.config.ts`
- **THEN** `theme.extend.colors` exposes `bg`, `surface`, `fg`, `muted`, `border`, `accent`, `accent-soft`, `accent-strong`, `accent-deep`, `success`, `warning`, `error`, `info` (and their `-soft` variants)
- **AND** `theme.extend.fontFamily` exposes `display`, `body`, `mono`
- **AND** all values reference the imported `tokens` object

#### Scenario: Component uses token-derived class
- **WHEN** a developer writes `<div className="bg-accent text-bg font-body">`
- **THEN** the compiled CSS uses `oklch(64% 0.16 38)` and `oklch(99% 0.006 60)` (the canonical token values)

---

### Requirement: Admin routes and packaging
The public login route is `/admin/login`. Authenticated operators have access to `/admin/dashboard`, `/admin/products`, `/admin/orders`, `/admin/orders/{id}`, `/admin/refunds` and `/admin/banners`. Product creation and editing open a dialog in the product list. Spring Boot serves the built admin assets. Development uses Vite with a same-origin API proxy.

#### Scenario: Navigation and refresh
- **WHEN** the operator reloads a filtered admin page
- **THEN** the server returns the admin UI and the page restores supported filters from the URL
- **AND** the application does not redirect to an external login destination

#### Scenario: Products and order fulfillment
- **WHEN** the operator opens a stock alert
- **THEN** the UI fetches the target product by ID, even when it is absent from the first list page
- **AND** editing a product uses the loaded update time to detect conflicting changes
- **WHEN** the operator opens an order
- **THEN** the page shows its saved shipping snapshot, note, totals and available actions
- **AND** refunds are reviewed using the selected refund ID, with a required explanation for rejection

#### Scenario: Narrow screen
- **WHEN** the operator opens the main lists at a viewport width of 390 pixels
- **THEN** records wrap within the viewport and dialog actions remain accessible by vertical scrolling

---

### Requirement: Visual baseline refresh
The admin UI SHALL use the OKLch-based token system for all colors, typography, radii, and shadows. The admin UI MUST NOT use any Tailwind default colors (e.g. `bg-blue-500`, `text-red-600`) — all color usage MUST go through the token-derived utilities (`bg-accent`, `text-fg`, etc.). The design posture documented in the `visual-design-system` capability applies to the admin UI equally.

#### Scenario: No default Tailwind colors in components
- **WHEN** a developer searches `admin-ui/src/` for Tailwind color classes
- **THEN** the search finds no matches for `bg-(red|blue|green|yellow|purple|pink|gray|slate|zinc|neutral|stone|amber|orange|lime|emerald|teal|cyan|sky|indigo|violet|fuchsia|rose)-[0-9]`
- **AND** all color usage is via token-derived classes

#### Scenario: Three-font typography system in use
- **WHEN** a developer inspects any rendered admin UI page
- **THEN** headings and prices use the `font-display` (Fraunces) family
- **AND** body text uses the `font-body` (Inter Tight) family
- **AND** order IDs and numeric KPIs use the `font-mono` (Geist Mono) family

---

### Requirement: Login form and lockout UX
The form requires a username and password. A successful `POST /api/admin/auth/cookie-login` returns 204. The remember option persists only the username. Passwords and session tokens must stay out of web storage.

#### Scenario: User submits invalid credentials
- **WHEN** login returns HTTP 401
- **THEN** the form keeps the username, clears the password, shows "用户名或密码错误" and allows retry

#### Scenario: A wait is required
- **WHEN** the server reports 423 ACCOUNT_LOCKED, 429 AUTH_LOCKED or 429 RATE_LIMITED
- **THEN** the form distinguishes account lockout, IP lockout and temporary rate limiting
- **AND** it uses `retryAfterSeconds` or `Retry-After` to calculate the end of the wait and disables submission until then
- **AND** the current tab restores the deadline from `sessionStorage` under `seafood-admin-ui:login-lockout` on refresh

### Requirement: Dashboard indicators and shortcuts
The dashboard uses `GET /api/admin/dashboard` to show daily confirmed sales, new orders, average confirmed order value and out-of-stock products. Daily metrics use UTC+8. The shipment shortcut counts all PAID orders. The top ten products reflect confirmed sales among the latest 500 orders.

#### Scenario: Stock and shipping shortcuts
- **WHEN** the operator clicks the shipment count or out-of-stock card
- **THEN** the UI opens `/admin/orders?status=PAID` or `/admin/products?status=OUT_OF_STOCK` respectively
- **AND** status and category filters are applied before pagination and to the corresponding CSV export

#### Scenario: Product count by category
- **WHEN** the operator selects a category count on the dashboard
- **THEN** the product list shows that category across all statuses, including discontinued and out-of-stock products

---

### Requirement: Dashboard LowStockList 三段着色
仪表盘库存预警列表 `LowStockList` SHALL 按库存数量分三段着色：
- `stock === 0`：显示「已售罄」红色 badge（`text-destructive` / `bg-destructive/10` border），不显示数字
- `1 ≤ stock < 5`：数字显示为橙色（`text-orange-600 font-semibold`）
- `5 ≤ stock < 10`：数字显示为黄色（`text-yellow-600 font-medium`）

#### Scenario: stock=0 显示已售罄 badge
- **WHEN** `lowStock` 列表中某商品 `stock === 0`
- **THEN** 该行库存列渲染「已售罄」badge，class 含 `text-destructive`
- **AND** 不渲染数字 `0`

#### Scenario: stock 在 [1,5) 显示橙色
- **WHEN** `lowStock` 列表中某商品 `1 ≤ stock < 5`
- **THEN** 该行库存数字的 class 含 `text-orange-600`

#### Scenario: stock 在 [5,10) 显示黄色
- **WHEN** `lowStock` 列表中某商品 `5 ≤ stock < 10`
- **THEN** 该行库存数字的 class 含 `text-yellow-600`

---

### Requirement: Dashboard LowStockList 缩略图列
`LowStockList` 表格 SHALL 在「商品」列渲染 32×32 px 缩略图（`h-8 w-8 rounded object-cover`）：
- 若 `imageUrl` 有值：渲染 `<img src={imageUrl} loading="lazy">`，`onError` 降级到灰色占位
- 若 `imageUrl` 为 `null` 或空字符串：渲染灰色占位 div（`bg-muted`），不渲染 `<img>`

#### Scenario: 商品有 imageUrl 渲染缩略图
- **WHEN** `lowStock[i].imageUrl` 为非空字符串
- **THEN** 该行渲染 `<img>` 元素，`src` 等于 `imageUrl`，class 含 `rounded`

#### Scenario: 商品无 imageUrl 渲染灰色占位
- **WHEN** `lowStock[i].imageUrl` 为 `null` 或 `""`
- **THEN** 该行渲染灰色占位 div，class 含 `bg-muted`
- **AND** 不渲染 `<img>` 元素

---

### Requirement: Dashboard LowStockList 空态
`LowStockList` 在 `items.length === 0` 时 SHALL 渲染绿色空态，包含：
- 绿色圆形图标（`CheckCircle2`，`text-green-600`）
- 文字「库存健康」

#### Scenario: lowStock 为空数组
- **WHEN** `GET /api/admin/dashboard` 返回 `lowStock: []`
- **THEN** 仪表盘库存预警区域渲染「库存健康」文字
- **AND** 不渲染表格行

---

### Requirement: Dashboard LowStockList 补货链接
`LowStockList` 每行 SHALL 渲染「去补货」链接，目标为 `/admin/products?highlight=${id}`，
使商家可在商品列表中定位并处理低库存商品。

#### Scenario: 点击「去补货」导航到商品列表
- **WHEN** 用户点击某商品行的「去补货」链接
- **THEN** 浏览器导航到 `/admin/products?highlight=${该商品id}`

---
