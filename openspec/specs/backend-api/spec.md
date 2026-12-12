# Spec: backend-api

## Purpose

[TBD — see change `refactor-rust-rebuild-frontend` for context. Defines the HTTP contract for the single-module Spring Boot backend, including product/cart/order CRUD, admin BFF aggregation, uniform error responses, and static admin asset hosting.]

## Requirements

### Requirement: Customer phone number binding
Both `POST /api/users/me/phone` and the legacy `PATCH /api/users/me/phone` SHALL validate the phone authorization code and bind the exchanged number to the authenticated caller. The uni-app client SHALL use POST because the WeChat request method list omits PATCH.

#### Scenario: Bind a phone from the mini-program
- **WHEN** a signed-in customer sends a valid code to the POST endpoint
- **THEN** the response contains the updated profile of the signed-in customer, regardless of user IDs in the body
- **AND** a blank code is rejected with HTTP 400 without changing the stored number

### Requirement: Public product browsing
The system SHALL expose product browsing endpoints that allow any client (authenticated or anonymous) to list and inspect products. Public listing (with or without a `category` filter) MUST only surface products whose `status` is `ACTIVE`, filtered at the persistence-query level (not by post-hoc in-memory override). A single product document with an unrecognized/illegal `status` value in the database MUST NOT cause the entire listing query to fail; the offending document MUST be excluded from results while the rest of the page returns normally.

#### Scenario: Anonymous client lists products
- **WHEN** a client calls `GET /api/products` without an authentication token
- **THEN** the system returns a paginated list of products with status 200

#### Scenario: Anonymous client lists products by category
- **WHEN** a client calls `GET /api/products?category=<name>`
- **THEN** the system returns only products in that category whose `status` is `ACTIVE`, with status 200
- **AND** the query filters by status at the database level rather than overriding the in-memory status of returned documents

#### Scenario: Category listing tolerates a corrupted status value
- **WHEN** the `products` collection contains a document in the requested category whose `status` field does not match any `ProductStatus` enum constant
- **THEN** `GET /api/products?category=<name>` still returns HTTP 200 with the remaining valid-status products in that category
- **AND** does not return HTTP 500 or an unrelated 403

#### Scenario: Anonymous client views a single product
- **WHEN** a client calls `GET /api/products/{id}` with a valid product id
- **THEN** the system returns the product payload with status 200

#### Scenario: Anonymous client requests a missing product
- **WHEN** a client calls `GET /api/products/{id}` with an id that does not exist
- **THEN** the system returns HTTP 404 with an `ErrorResponse` body whose `code` is `NOT_FOUND`

### Requirement: Admin product management
The system SHALL restrict product create / update / delete operations to ADMIN role and persist changes to MongoDB.

#### Scenario: Admin creates a product
- **WHEN** an ADMIN user calls `POST /api/products` with a valid product body
- **THEN** the system persists the product and returns 201 with the created resource

#### Scenario: CUSTOMER attempts to create a product
- **WHEN** a CUSTOMER user calls `POST /api/products` with a valid product body
- **THEN** the system returns HTTP 403

#### Scenario: Anonymous attempts to create a product
- **WHEN** an unauthenticated client calls `POST /api/products`
- **THEN** the system returns HTTP 401

#### Scenario: Admin updates a product
- **WHEN** an ADMIN user calls `PUT /api/products/{id}` with a valid body
- **THEN** the system updates the product and returns 200 with the updated resource

#### Scenario: Admin deletes a product
- **WHEN** an ADMIN user calls `DELETE /api/products/{id}` for an existing product
- **THEN** the system removes the product and returns 204

### Requirement: Customer cart operations
The system SHALL provide per-user cart endpoints that are accessible only to the owning CUSTOMER (or any ADMIN).

#### Scenario: CUSTOMER adds an item to their cart
- **WHEN** a CUSTOMER calls `POST /api/cart/items` with a productId and quantity
- **THEN** the system upserts the cart document for that user and returns the updated cart with status 200

#### Scenario: CUSTOMER views their cart
- **WHEN** a CUSTOMER calls `GET /api/cart`
- **THEN** the system returns the cart scoped to the authenticated user's id with status 200

#### Scenario: CUSTOMER clears their cart
- **WHEN** a CUSTOMER calls `DELETE /api/cart`
- **THEN** the system removes all items from that user's cart and returns 204

#### Scenario: One CUSTOMER attempts to read another CUSTOMER's cart
- **WHEN** a CUSTOMER calls `GET /api/cart?userId=<otherUserId>`
- **THEN** the system ignores the query parameter and returns the caller's own cart with status 200

#### Scenario: CUSTOMER updates a cart item's quantity
- **WHEN** a CUSTOMER calls `PUT /api/cart/items/{productId}` with a positive `quantity`
- **THEN** the system replaces that line's quantity (does not add to it) and returns the updated cart with status 200

#### Scenario: CUSTOMER updates the quantity of a line that is not in their cart
- **WHEN** a CUSTOMER calls `PUT /api/cart/items/{productId}` for a productId not present in their cart
- **THEN** the system returns HTTP 404 with `code=NOT_FOUND` and does not mutate the cart

#### Scenario: CUSTOMER toggles a cart item's selected state
- **WHEN** a CUSTOMER calls `PATCH /api/cart/items/{productId}` with no body
- **THEN** the system flips that line's `selected` boolean (true→false or false→true) and returns the updated cart with status 200

#### Scenario: CUSTOMER toggles selection of a line that is not in their cart
- **WHEN** a CUSTOMER calls `PATCH /api/cart/items/{productId}` for a productId not present in their cart
- **THEN** the system returns HTTP 404 with `code=NOT_FOUND` and does not mutate the cart

### Requirement: Order lifecycle
The system SHALL let CUSTOMERs place orders from their cart and read their own orders, while ADMINs SHALL be able to read all orders and advance order status. Order pricing (shipping fee and discount) is computed authoritatively on the server; the client MAY submit a `shippingMethod` selection but MUST NOT submit or influence the final `totalAmount` directly.

#### Scenario: CUSTOMER places an order
- **WHEN** a CUSTOMER calls `POST /api/orders` with a non-empty cart
- **THEN** the system creates an Order with status `PENDING`, captures price/stock snapshots, decrements product stock, and returns 201 with the order payload

#### Scenario: CUSTOMER places an order with insufficient stock
- **WHEN** a CUSTOMER calls `POST /api/orders` and any cart item quantity exceeds available stock
- **THEN** the system returns HTTP 409 with `code=DOMAIN` and does not mutate any document

#### Scenario: CUSTOMER lists their own orders
- **WHEN** a CUSTOMER calls `GET /api/orders`
- **THEN** the system returns only orders whose `userId` matches the authenticated principal

#### Scenario: Admin ships a PAID order
- **WHEN** an ADMIN calls `POST /api/orders/{id}/ship` on a `PAID` order
- **THEN** the system transitions the order to `SHIPPED` and returns 200

#### Scenario: Admin ships a PENDING order
- **WHEN** an ADMIN calls `POST /api/orders/{id}/ship` on a `PENDING` order
- **THEN** the system returns HTTP 409 with `code=DOMAIN` describing the invalid transition

#### Scenario: CUSTOMER checks out selected cart lines
- **WHEN** a CUSTOMER posts `fromCart=true`, a non-empty list of distinct product IDs and quantities in `items`, and their own `addressId` to `POST /api/orders`
- **THEN** the server verifies the selected quantities against the current cart before reserving stock
- **AND** after saving the order, the server removes only purchased lines if the cart version is still current
- **AND** a stale cart or missing address returns HTTP 409 before any stock is reserved

#### Scenario: Shipping details survive address book changes
- **WHEN** a CUSTOMER places an order with `addressId` and an optional `remark` up to 50 characters long
- **THEN** the server copies the recipient name, phone, region and street address from the authenticated customer's address book into `shippingAddress`, stores the trimmed remark and records the shipping method
- **AND** changing or deleting the address does not affect `GET /api/orders/{id}`
- **AND** historical orders without a shipping snapshot remain readable
- **AND** a CUSTOMER querying another customer's order receives HTTP 404

#### Scenario: CUSTOMER places a direct-buy order with explicit items
- **WHEN** a CUSTOMER calls `POST /api/orders` with a non-empty `items` array (each `{productId, quantity}`) and `fromCart` false or omitted
- **THEN** the system creates an Order from exactly those items (captures price/stock snapshots, decrements product stock, returns 201), and does NOT read from or mutate the CUSTOMER's cart

#### Scenario: CUSTOMER places a direct-buy order with insufficient stock
- **WHEN** a CUSTOMER calls `POST /api/orders` with an explicit `items` array where any line's quantity exceeds available stock
- **THEN** the system returns HTTP 409 with `code=DOMAIN`, does not mutate any document, and does not touch the cart

#### Scenario: CUSTOMER places an order without an items body
- **WHEN** a CUSTOMER calls `POST /api/orders` with no request body or with both `fromCart` and `items` omitted
- **THEN** the system checks out the selected cart lines and retains unselected lines
- **AND** explicitly sending either boolean value for `fromCart` requires both an address and a non-empty list of items

#### Scenario: Order total includes shipping fee and discount
- **WHEN** a CUSTOMER calls `POST /api/orders` with `shippingMethod` set to a paid option (顺丰速运 / 中通快递) and an item subtotal ≥ ¥100
- **THEN** the created order's `totalAmount` equals `subtotal + shippingFee - discount`, where `shippingFee` is looked up server-side from the shipping method and `discount` is computed server-side from the ≥¥100 threshold rule
- **AND** the `OrderResponse` payload exposes `subtotal`, `shippingFee`, and `discount` alongside `totalAmount`

#### Scenario: Order without an explicit shipping method defaults to free shipping
- **WHEN** a CUSTOMER calls `POST /api/orders` with no `shippingMethod` field
- **THEN** the system treats it as `FREE` (shippingFee = 0) for pricing purposes

#### Scenario: Client-submitted total amount is ignored
- **WHEN** a CUSTOMER's request body contains any field resembling a total/amount override
- **THEN** the system computes `totalAmount` itself from items, shipping method, and discount rule, ignoring any client-submitted amount

### Requirement: Optional MongoDB transactions for orders
When `SEAFOOD_ORDERS_TRANSACTIONS=true`, order operations MUST use a replica set or sharded MongoDB cluster. An explicitly enabled standalone deployment MUST fail at startup. The default remains false for existing standalone installations.

#### Scenario: Two sessions submit the same selected cart
- **WHEN** two sessions of the same buyer submit identical cart lines concurrently in transaction mode
- **THEN** only one order commits and its stock is reserved once
- **AND** unrelated cart lines remain unchanged

#### Scenario: A dependent write fails
- **WHEN** cart cleanup fails during checkout, stock restoration fails during cancellation, or order and refund writes cannot both commit
- **THEN** the transaction rolls back the related changes
- **AND** the server does not start another checkout if the outcome of the commit is unknown

### Requirement: Admin cookie session
The admin UI SHALL log in using `POST /api/admin/auth/cookie-login` and restore the session using `GET /api/admin/auth/session`. Its access token is an HttpOnly cookie. Cookie-authenticated mutations require the session's `X-CSRF-Token` from `GET /api/admin/auth/csrf`.

#### Scenario: A browser sends a mutation without the matching token
- **WHEN** an admin cookie is the credential and the CSRF token is missing or incorrect
- **THEN** the server replies with HTTP 403 and `CSRF_TOKEN_MISMATCH` before invoking the action

### Requirement: Admin BFF aggregation
The system SHALL expose three aggregated read endpoints under `/api/admin/**` for the admin UI; each endpoint SHALL assemble data by calling the in-process application services (no network calls) and SHALL be restricted to ADMIN role.

#### Scenario: Admin fetches order detail
- **WHEN** an ADMIN calls `GET /api/admin/orders/{id}/detail`
- **THEN** the system returns HTTP 200 with the order snapshot, the latest refund if available, customer summary and current products
- **AND** missing accounts or deleted products have null references and do not prevent the merchant viewing the original order
- **AND** the dashboard, order list and CSV export omit the recipient address, phone and remark

#### Scenario: Admin fetches product stats
- **WHEN** an ADMIN calls `GET /api/admin/products/stats`
- **THEN** the system returns `{ total, onSale, outOfStock, byCategory: { ... } }` with status 200

#### Scenario: Admin fetches the dashboard
- **WHEN** an ADMIN calls `GET /api/admin/dashboard`
- **THEN** the system returns order statistics, product statistics, recent order summaries, the seven-day trend, stock alerts and top products
- **AND** `orderStats.awaitingShipment` counts every PAID order, including orders placed before today
- **AND** today starts at midnight UTC+8. Only PAID, SHIPPED and COMPLETED orders placed today contribute to `gmvToday` and `avgOrderToday`
- **AND** `productStats.outOfStock` counts products in OUT_OF_STOCK status. The ten lowest stock alerts exclude discontinued products

#### Scenario: Non-admin calls a BFF endpoint
- **WHEN** a CUSTOMER calls any `GET /api/admin/**` endpoint
- **THEN** the system returns HTTP 403

### Requirement: Uniform error responses
The system SHALL translate all unhandled and domain exceptions into a single `ErrorResponse` shape with a stable `code` and human-readable `message`. This applies to unclassified/unexpected exceptions as well: they MUST NOT be allowed to fall through to a generic authorization rejection or an unrelated status code. The `/error` internal dispatch path MUST NOT be blocked by the authorization allowlist's catch-all deny rule.

#### Scenario: Validation failure on request body
- **WHEN** a controller receives a request whose body fails Bean Validation
- **THEN** the system returns HTTP 400 with `code=VALIDATION` and a `fieldErrors` map

#### Scenario: Domain rule violation
- **WHEN** any application service throws `DomainException`
- **THEN** the system returns HTTP 409 with `code=DOMAIN` and the exception message

#### Scenario: Resource not found
- **WHEN** any application service throws `NotFoundException`
- **THEN** the system returns HTTP 404 with `code=NOT_FOUND` and the exception message

#### Scenario: Unclassified exception
- **WHEN** any controller/service/repository call throws an exception not covered by a specific `@ExceptionHandler`
- **THEN** the system returns HTTP 500 with `code=INTERNAL` and a generic message (no stack trace or internal details in the body)
- **AND** the response is NOT HTTP 403 and is NOT an empty body

#### Scenario: /error path is not blocked by authorization
- **WHEN** a request is internally redispatched to `/error` (e.g. an exception not caught by any `@ExceptionHandler`, or a framework-level dispatch failure)
- **THEN** the security filter chain does not reject it with `denyAll`
- **AND** the response still carries a `{code,message}`-shaped body, not Spring Boot's default error attributes shape

### Requirement: Static admin asset hosting
The system SHALL serve the production admin-ui build artifacts from `classpath:/static/admin/**` at the URL prefix `/admin/**` and SHALL fall back to `index.html` for unknown client routes.

#### Scenario: Client requests the admin SPA root
- **WHEN** a browser requests `GET /admin/`
- **THEN** the system returns 200 with the SPA `index.html`

#### Scenario: Client requests an admin SPA sub-route
- **WHEN** a browser requests `GET /admin/orders/123` directly
- **THEN** the system returns 200 with the SPA `index.html` (history-API fallback)

#### Scenario: Client requests a missing static asset
- **WHEN** a browser requests `GET /admin/missing.js`
- **THEN** the system returns 404 and does not fall back to `index.html`


### Requirement: SCA 扫描隔离性

The OWASP Dependency-Check task (`dependencyCheckAnalyze`) SHALL NOT be wired as a dependency of `./gradlew check`, and the build configuration SHALL NOT execute it from the JVM check pipeline (`.github/workflows/ci.yml`). The task SHALL only be executed by the dedicated security pipeline (`.github/workflows/security.yml`).

The system MUST keep the NVD datafeed cache (`~/.gradle/dependency-check-data`) scoped to the security pipeline so that running the task from `check` would create a second cold-start download path that bypasses the weekly-bucket cache key and the `NVD_API_KEY` injection.

#### Scenario: gradle check 不跑 Dep-Check

- **WHEN** a developer runs `./gradlew check` locally or in `ci.yml`
- **THEN** the build does NOT execute `dependencyCheckAnalyze`, and the build's task graph SHALL NOT include a path from `check` to `dependencyCheckAnalyze`

#### Scenario: Dep-Check 仅在 security.yml 跑

- **WHEN** the CI pipeline triggers a build
- **THEN** only the `security.yml → dependency-check` job executes `dependencyCheckAnalyze`; `ci.yml` MUST NOT have a step or dependency that invokes it

#### Scenario: 回退检测 — check.dependsOn 重新指向 Dep-Check

- **WHEN** a PR modifies `backend/build.gradle` to add `tasks.named('check') { dependsOn 'dependencyCheckAnalyze' }` (or any equivalent wiring)
- **THEN** the PR review SHALL reject the change as a regression of this requirement, regardless of any justifying comment in the build script

### Requirement: Backend HTTP responses include baseline security headers
Every HTTP response served by the backend — JSON API, BFF, static admin assets, and `/actuator/**` — SHALL include the baseline security header set defined in capability `runtime-security`. Existing endpoint behavior (status codes, body shape, `code` values) SHALL remain unchanged.

#### Scenario: JSON API response carries security headers
- **WHEN** any existing endpoint under `/api/**` (e.g. `GET /api/products`) returns a response
- **THEN** the response carries `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` headers per `runtime-security`

#### Scenario: Static admin response carries security headers
- **WHEN** a browser fetches a static admin asset under `/admin/**`
- **THEN** the response carries the same security header set

#### Scenario: Error response carries security headers
- **WHEN** the global exception handler returns an `ErrorResponse` (4xx or 5xx)
- **THEN** the response carries the same security header set

### Requirement: Admin BFF endpoints enforce a request rate limit
Every endpoint under `/api/admin/**` (including BFF aggregation, admin product CRUD, and admin auth) SHALL enforce the 60 rpm **fixed-window** limit defined in capability `runtime-security`. Excess requests SHALL receive HTTP 429 with an `ErrorResponse` whose `code` is `RATE_LIMITED`. The non-admin endpoints under `/api/**` SHALL NOT be rate-limited by this rule. PR review #27: prior wording "token-bucket" was inaccurate.

#### Scenario: BFF dashboard rate-limited
- **WHEN** an ADMIN client issues a 61st request to `GET /api/admin/dashboard` within 60 seconds
- **THEN** the response is HTTP 429 with `code=RATE_LIMITED` and the `Retry-After` header set

#### Scenario: Admin product CRUD rate-limited
- **WHEN** an ADMIN client issues a 61st request to `POST /api/admin/products` (or any admin write path) within 60 seconds
- **THEN** the response is HTTP 429 with `code=RATE_LIMITED`

#### Scenario: Non-admin path not rate-limited
- **WHEN** a CUSTOMER client issues 100 requests to `GET /api/products` within 60 seconds
- **THEN** every response is 200 (no `RATE_LIMITED` body), because `/api/products` is outside `/api/admin/**`

### Requirement: Admin product batch endpoints
The ADMIN interface supports duplication, inventory updates and CSV export.

#### Scenario: Duplicate a product
- **WHEN** an ADMIN calls `POST /api/admin/products/{id}/duplicate` for an existing product
- **THEN** a new product is created with name "{sourceName} (副本)", zero stock, new SKU IDs and `status=OUT_OF_STOCK`
- **AND** the response is HTTP 201 with a location for the new product

#### Scenario: Edit a product after checkout
- **WHEN** a product edit includes an obsolete `expectedUpdatedAt`
- **THEN** the server returns HTTP 409 and leaves the newly reserved stock intact

#### Scenario: Delete a referenced product
- **WHEN** an ADMIN tries to delete a product required by a pending, paid or refunding order, or referenced by a banner
- **THEN** the server returns HTTP 409 and retains the product

#### Scenario: Export products by category
- **WHEN** an ADMIN calls `GET /api/admin/products/export?category=鱼类`
- **THEN** the response is a UTF-8 CSV of matching products named `products.csv`

---

### Requirement: Admin image upload endpoint
`POST /api/admin/uploads` accepts 1 to 9 multipart files under `files` for an ADMIN. Accepted MIME types are JPEG, PNG and WebP. The limit is 5 MiB per image. Local storage uses `SEAFOOD_UPLOAD_DIR`.

#### Scenario: Upload one image
- **WHEN** an ADMIN uploads one 1 MiB JPEG
- **THEN** the server returns HTTP 200 with a `files` array containing `url`, `size` and `mime`
- **AND** the storefront resolves relative upload paths against the API origin

#### Scenario: Oversize file rejected
- **WHEN** the operator submits a file larger than 5 MiB
- **THEN** the server returns HTTP 413 with `code: "FILE_TOO_LARGE"`
- **AND** no image from the invalid batch is retained

---

### Requirement: Admin order operations
The ADMIN endpoints support shipping, cancellation of unpaid orders, printing and export. Carrier and tracking number must be supplied together. Each batch entry commits independently.

#### Scenario: Filter before paging or exporting
- **WHEN** an ADMIN selects a status or exact order ID
- **THEN** `GET /api/admin/orders` filters by `status` and `orderId` before pagination
- **AND** `GET /api/admin/orders/export` accepts the same filters and returns up to 500 of the latest matching orders as UTF-8 CSV
- **AND** `GET /api/admin/products/export` accepts the product list's `category` and `status` filters

#### Scenario: Mixed batch outcome
- **WHEN** an ADMIN submits 1 to 50 distinct order IDs to `POST /api/admin/orders/batch-ship`
- **THEN** each eligible PAID order is shipped and failures are reported per order in `failed`
- **AND** the response contains `successIds`, `failed`, `total`, `successCount` and `failedCount`

#### Scenario: Ship and supplement tracking
- **WHEN** an ADMIN submits `POST /api/admin/orders/{id}/ship` for a PAID order
- **THEN** it transitions to SHIPPED, optionally with carrier and tracking number
- **AND** `POST /api/admin/orders/{id}/tracking` can add the missing pair once to a shipped order with no tracking

#### Scenario: Picklist generation
- **WHEN** the operator calls `GET /api/admin/orders/{id}/print-picklist`
- **THEN** the response is printable HTML with the order snapshot and escaped user text

---

### Requirement: Customer order action endpoints
The system SHALL expose the following customer-side order action endpoints:
- `POST /api/orders/{id}/cancel` — cancel a `PENDING` order
- `POST /api/orders/{id}/pay` — pay a `PENDING` order
- `POST /api/orders/{id}/remind-ship` — record the first reminder on a `PAID` order and return 204 without changing its status
- `POST /api/orders/{id}/confirm-receive` — confirm receipt on a `SHIPPED` order (transitions to `COMPLETED`)
- `POST /api/orders/{id}/rebuy` — re-buy from any terminal-state order (returns cart items)
- `POST /api/orders/{id}/refund` — request refund on a `PAID`, `SHIPPED` or `COMPLETED` order
- `GET /api/orders/{id}/tracking` — fetch the tracking value object (returns `null` if not yet shipped)

Each endpoint MUST return HTTP 409 with `code: "INVALID_STATE"` if the current `Order.status` is not in the allowed set for that action. The detailed transition matrix is defined in the `order-customer-state-machine` capability.

#### Scenario: Cancel a PENDING order
- **WHEN** the customer calls `POST /api/orders/{id}/cancel` on a PENDING order
- **THEN** the system transitions the order to `CANCELLED` and returns HTTP 200

#### Scenario: Cancel a PAID order is rejected
- **WHEN** the customer calls `POST /api/orders/{id}/cancel` on a PAID order
- **THEN** the system returns HTTP 409 with `code: "INVALID_STATE"`

#### Scenario: Re-buy from a terminal order
- **WHEN** the customer calls `POST /api/orders/{id}/rebuy` on a `COMPLETED`, `CANCELLED`, or `REFUNDED` order
- **THEN** the system returns a JSON array of `CartItem` objects (with `productId`, `skuId` if applicable, `quantity`)

#### Scenario: Refund request on PAID order
- **WHEN** the customer calls `POST /api/orders/{id}/refund` with a non-empty reason on a PAID order
- **THEN** the system creates a `Refund` aggregate with `status=REQUESTED`
- **AND** transitions the parent order to `REFUNDING`
- **AND** returns HTTP 201 with the refund id

#### Scenario: Tracking on PENDING order
- **WHEN** the customer calls `GET /api/orders/{id}/tracking` on a PENDING order
- **THEN** the response is HTTP 200 with `{ tracking: null }`

---

### Requirement: Order aggregate extension
The system SHALL extend the `Order` aggregate to include:
- `tracking: Tracking` (nullable value object with `carrier`, `trackingNumber`, `events: List<TrackingEvent>`)
- `refundId: UUID` (nullable reference to a `Refund` aggregate, set when a refund is requested)

The `OrderStatus` enum SHALL include the new value `REFUNDING`. The existing values `PENDING` / `PAID` / `SHIPPED` / `COMPLETED` / `CANCELLED` remain unchanged.

#### Scenario: OrderStatus includes REFUNDING
- **WHEN** a developer inspects `OrderStatus`
- **THEN** the enum contains at minimum: `PENDING`, `PAID`, `SHIPPED`, `COMPLETED`, `CANCELLED`, `REFUNDING`

#### Scenario: Tracking populated by ship
- **WHEN** `OrderService.ship()` is called on a PAID order
- **THEN** the system populates `Order.tracking` with a `SHIPPED` event at the current timestamp
- **AND** transitions the order to `SHIPPED`

---

### Requirement: Refund sub-aggregate
A refund stores the order ID, buyer ID, original order status, amount, request reason, timestamps and review status. The reviewer's rejection reason is stored separately in `rejectReason`.

#### Scenario: The merchant rejects a request
- **WHEN** a refund is rejected with a nonblank reason
- **THEN** the order returns to its prior PAID, SHIPPED or COMPLETED status
- **AND** the buyer and ADMIN can see the decision in `latestRefund` on the order detail and the buyer can submit a new request

#### Scenario: The merchant approves a request
- **WHEN** a pending request is approved
- **THEN** the order transitions to REFUNDED
- **AND** inventory is automatically restored only for a full refund of a previously PAID, unshipped order
- **AND** a second approval cannot restore inventory again

---

### Requirement: Dashboard payload extension
The `GET /api/admin/dashboard` response payload MUST include the keys `kpis`, `trend7d`, `recentOrders`, and `lowStock`. The `trend7d` value MUST be a list of exactly 7 entries each shaped `{ date: "YYYY-MM-DD", orderCount: int, gmv: BigDecimal }` covering the prior 7 days. The `lowStock` value MUST be a list of at most 10 entries each shaped `{ productId, name, category, stock }` ordered by `stock` ascending.

#### Scenario: Dashboard payload shape
- **WHEN** an `INTERNAL_OPERATOR` calls `GET /api/admin/dashboard`
- **THEN** the response JSON contains `kpis` (object), `trend7d` (length 7), `recentOrders` (list), and `lowStock` (length ≤ 10)
- **AND** each `trend7d` entry has a `date` in `YYYY-MM-DD` form

#### Scenario: Low-stock list ordering
- **WHEN** 15 products have `stock < 10`
- **THEN** the dashboard's `lowStock` field returns the 10 with the lowest stock (ascending)

---

### Requirement: Product aggregate extension for SKUs
The system SHALL extend the `Product` aggregate to include a nullable `skus: List<SKU>` collection. Each `SKU` value object MUST have fields: `id` (UUID, server-generated), `spec` (string, 1-50 chars), `unitPrice` (BigDecimal, > 0), `stock` (int, ≥ 0), `position` (int, unique within product). When `skus` is null or empty, `Product.price` and `Product.stock` are the effective single-SKU representation. When `skus` is non-empty, `Product.price` and `Product.stock` MUST be ignored for display and inventory, and SKU values take precedence.

The system MUST reject product create/update payloads with duplicate `spec` values within `skus` with HTTP 409 `code: "DUPLICATE_SKU_SPEC"`. Inventory deduction during order create MUST use the SKU's `stock`, not `Product.stock`, when SKUs are present.

#### Scenario: Create product with SKUs
- **WHEN** an `INTERNAL_OPERATOR` calls `POST /api/products` with a payload containing `skus: [{ spec: "500g/份", unitPrice: 68, stock: 50, position: 1 }, { spec: "1kg/份", unitPrice: 128, stock: 20, position: 2 }]`
- **THEN** the system persists the product with the SKUs
- **AND** returns HTTP 201

#### Scenario: Duplicate SKU spec rejected
- **WHEN** the payload contains two SKUs with the same `spec` value
- **THEN** the system returns HTTP 409 with `code: "DUPLICATE_SKU_SPEC"`

#### Scenario: Order create deducts from SKU stock
- **WHEN** a customer submits an order for 2 units of a SKU with `stock: 50`
- **THEN** the system atomically decrements the SKU's `stock` by 2 to 48
- **AND** `Product.stock` is unchanged

#### Scenario: Insufficient SKU stock
- **WHEN** a customer submits an order for 5 units of a SKU with `stock: 3`
- **THEN** the system returns HTTP 409 with `code: "INSUFFICIENT_STOCK"` and `{ skuId, availableStock: 3 }`
- **AND** no inventory is deducted

---

### Requirement: Admin refund review endpoints
`GET /api/admin/refunds` lists refunds filtered by `status` and optional `orderId`. Review actions use the refund ID.

#### Scenario: Approve a pending refund
- **WHEN** an ADMIN calls `POST /api/admin/refunds/{id}/approve` on the current request
- **THEN** the system returns HTTP 200 and transitions the parent order to REFUNDED

#### Scenario: Reject a pending refund
- **WHEN** an ADMIN calls `POST /api/admin/refunds/{id}/reject` with a reason in the JSON body or legacy query parameter
- **THEN** the server requires a nonblank reason of at most 200 characters
- **AND** missing or invalid reasons return HTTP 409 without changing either record

---

### Requirement: Customer order state-transition endpoints contract
The customer-side endpoints return HTTP 200 on success except for refund creation (201) and shipping reminders (204). Disallowed transitions return HTTP 409.

| Endpoint | Allowed from | Target state | Side effect | Counter |
|---|---|---|---|---|
| `POST /api/orders/{id}/cancel` | `PENDING` | `CANCELLED` | Restock products (SKU stock +N), refund any discount | `orders.cancelled{reason="user"}` |
| `POST /api/orders/{id}/pay` | `PENDING` | `PAID` | Capture payment (stub — increment counter only) | `orders.paid{paymentMethod="wechat", amountBucket}` |
| `POST /api/orders/{id}/confirm-receive` | `SHIPPED` | `COMPLETED` | None | `orders.completed` (new) |
| `POST /api/orders/{id}/rebuy` | `COMPLETED` / `CANCELLED` / `REFUNDED` | (no state change) | Returns cart items; caller adds to cart | `orders.rebuy` (new) |
| `POST /api/orders/{id}/refund` | `PAID` / `SHIPPED` / `COMPLETED` | `REFUNDING` | Creates Refund aggregate, sets `Order.refundId` | `orders.refunding{reason="customer"}` |
| `POST /api/orders/{id}/remind-ship` | `PAID` | (no state change) | Record the first reminder for the admin UI | `orders.remind_ship` (new) |
| `GET /api/orders/{id}/tracking` | (any) | n/a | Returns `{ tracking: Tracking | null }` | (no counter) |

Each endpoint MUST be reachable only by the order's owning customer or an ADMIN.

#### Scenario: Customer cancels a PENDING order
- **WHEN** the customer calls `POST /api/orders/{id}/cancel` on a PENDING order
- **THEN** the system transitions the order to `CANCELLED` and returns 200
- **AND** the SKU stock is incremented by the order's quantity
- **AND** `orders.cancelled{reason="user"}` is incremented by 1

#### Scenario: Customer pays a PENDING order
- **WHEN** the customer calls `POST /api/orders/{id}/pay` on a PENDING order with `totalAmount` in the "100to500" bucket
- **THEN** the system transitions the order to `PAID` and returns 200
- **AND** `orders.paid{paymentMethod="wechat", amountBucket="100to500"}` is incremented by 1

#### Scenario: Customer confirms a SHIPPED order
- **WHEN** the customer calls `POST /api/orders/{id}/confirm-receive` on a SHIPPED order
- **THEN** the system transitions the order to `COMPLETED` and returns 200
- **AND** `orders.completed` is incremented by 1

#### Scenario: Customer calls cancel on a PAID order
- **WHEN** the customer calls `POST /api/orders/{id}/cancel` on a PAID order
- **THEN** the system returns HTTP 409 with `code: "INVALID_STATE"` and a message "PAID orders cannot be cancelled, please request a refund"

#### Scenario: Customer calls confirm-receive on a PENDING order
- **WHEN** the customer calls `POST /api/orders/{id}/confirm-receive` on a PENDING order
- **THEN** the system returns HTTP 409 with `code: "INVALID_STATE"` and a message "Only SHIPPED orders can be confirmed received"

#### Scenario: Customer requests a refund on a PAID order
- **WHEN** the customer calls `POST /api/orders/{id}/refund` with a positive `amount` and nonblank `reason` on a PAID order
- **THEN** the system creates a `Refund` aggregate with `status: REQUESTED`
- **AND** transitions the parent order to `REFUNDING`
- **AND** sets `Order.refundId` to the new Refund's id
- **AND** returns HTTP 201 with a refund object containing `id`

#### Scenario: Customer rebuys a COMPLETED order
- **WHEN** the customer calls `POST /api/orders/{id}/rebuy` on a COMPLETED order
- **THEN** the system returns HTTP 200 with a JSON array of `CartItem` objects (`productId`, `quantity`, `skuId` if applicable)
- **AND** the order's status is unchanged
- **AND** `orders.rebuy` is incremented by 1

#### Scenario: Tracking query on PENDING order
- **WHEN** the customer calls `GET /api/orders/{id}/tracking` on a PENDING order
- **THEN** the response is HTTP 200 with `{ tracking: null }`

#### Scenario: Tracking query on SHIPPED order
- **WHEN** the customer calls `GET /api/orders/{id}/tracking` on a SHIPPED order
- **THEN** the response is HTTP 200 with `{ tracking: { carrier: "顺丰", trackingNumber: "SF123", events: [...] } }`

#### Scenario: One CUSTOMER calls cancel on another CUSTOMER's order
- **WHEN** CUSTOMER A calls `POST /api/orders/{orderB}/cancel`
- **THEN** the system returns HTTP 403 (or 404, matching the existing "own orders only" pattern)

---

### Requirement: Customer state-transition endpoint authorization
The 7 customer-side state-transition endpoints (`/cancel`, `/pay`, `/confirm-receive`, `/rebuy`, `/refund`, `/remind-ship`, `/tracking`) MUST be restricted to the order's owning customer (or any `INTERNAL_OPERATOR` role). Anonymous requests MUST return HTTP 401. The auth check MUST compare `Order.userId` to the JWT's `sub` claim for CUSTOMER tokens.

#### Scenario: Owner cancels own order
- **WHEN** CUSTOMER A (with `sub=userA`) calls `POST /api/orders/{orderA}/cancel` where `orderA.userId = userA`
- **THEN** the system proceeds with the transition and returns 200

#### Scenario: Non-owner attempts to cancel
- **WHEN** CUSTOMER B (with `sub=userB`) calls `POST /api/orders/{orderA}/cancel` where `orderA.userId = userA`
- **THEN** the system returns HTTP 403 with `code: "FORBIDDEN"`

#### Scenario: Anonymous attempts to pay
- **WHEN** an unauthenticated request hits `POST /api/orders/{id}/pay`
- **THEN** the system returns HTTP 401 with `code: "TOKEN_MISSING"` (or the standard `UNAUTHENTICATED` code)

---
