package com.seafood.order.application;

import com.seafood.order.api.dto.CartItemRequest;
import com.seafood.order.api.dto.CreateOrderRequest;
import com.seafood.order.domain.ShippingAddress;
import com.seafood.shared.security.UserPrincipal;
import com.seafood.user.application.UserService;
import com.seafood.order.api.dto.CartItemResponse;
import com.seafood.order.api.dto.OrderResponse;
import com.seafood.order.domain.SalesSummary;
import com.seafood.order.api.dto.RefundResponse;
import com.seafood.order.domain.Cart;
import com.seafood.order.domain.CartItem;
import com.seafood.order.domain.Order;
import com.seafood.order.domain.OrderAction;
import com.seafood.order.domain.OrderItem;
import com.seafood.order.domain.OrderStatus;
import com.seafood.order.domain.Refund;
import com.seafood.order.infra.CartRepository;
import com.seafood.order.infra.OrderDocument;
import com.seafood.order.infra.OrderMapper;
import com.seafood.order.infra.OrderRepository;
import com.seafood.order.domain.OrderTracking;
import com.seafood.order.domain.RefundStatus;
import com.seafood.order.infra.RefundDocument;
import com.seafood.order.infra.RefundMapper;
import com.seafood.order.infra.RefundRepository;
import com.seafood.product.infra.ProductRepository;
import com.seafood.shared.error.DomainException;
import com.seafood.shared.error.NotFoundException;
import com.seafood.shared.infra.Csv;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import com.seafood.shared.security.Role;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * 订单服务(参见 specs/backend-api §Order lifecycle)。
 *
 * <p>关键路径:
 * <ul>
 *   <li>create:读 cart → 拉商品最新价/库存 → 快照 → 调 ProductRepository.reserveStock
 *       (扣减失败回滚整个下单,见 catch)→ 持久化 → 移除已购行</li>
 *   <li>list:调用方角色决定 userId 过滤 — CUSTOMER 看自己,ADMIN 看全部</li>
 *   <li>ship/cancel:状态机集中规则,任何越界抛 DomainException</li>
 * </ul>
 *
 * <p>OpenSpec setup-observability-stack PR #3 — 业务计数器埋点
 * (design §D5 + specs/metrics-export §Business counters):
 * <ul>
 *   <li>{@code orders.created{paymentMethod}} — 下单成功时累加,tag 为支付渠道</li>
 *   <li>{@code orders.cancelled{reason}} — 取消成功时累加,tag 为取消原因</li>
 *   <li>{@code orders.paid{paymentMethod,amountBucket}} — 支付成功时累加,amount bucket
 *       由 {@link OrderMetrics#bucketize} 计算(design §ADR-OQ3 几何 4 档)</li>
 * </ul>
 * tag 全部为低基数字符串(wechat/admin/unknown,user/timeout/admin,lt100/100to500/500to2000/gte2000),
 * 满足 ArchUnit {@code MetricsCardinalityTest} 约束(参见 design §D5)。
 */
@Service
public class OrderService {

    private final UserService users;
    private final OrderTransactions transactions;
    private final OrderRepository orders;
    private final CartRepository carts;
    private final ProductRepository products;
    private final RefundRepository refunds;
    private final MeterRegistry meterRegistry;

    public OrderService(OrderRepository orders,
                        CartRepository carts,
                        ProductRepository products,
                        MeterRegistry meterRegistry) {
        this(orders, carts, products, null, meterRegistry);
    }

    /**
     * 4.7 引入:5 参构造(带 RefundRepository)保留给旧测试。
     * 旧 4 参构造保留用于历史测试/其他不涉及退款的场景,内部把 refunds 显式置 null;
     * 调用退款方法时若 refunds == null,Service 抛 IllegalStateException(防止线上
     * 漏配导致"silent skip 退款")。
     */
    public OrderService(OrderRepository orders,
                        CartRepository carts,
                        ProductRepository products,
                        RefundRepository refunds,
                        MeterRegistry meterRegistry) {
        this(orders, carts, products, refunds, meterRegistry, null, new OrderTransactions(null, false));
    }

    @Autowired
    public OrderService(OrderRepository orders, CartRepository carts, ProductRepository products,
                        RefundRepository refunds, MeterRegistry meterRegistry, UserService users,
                        OrderTransactions transactions) {
        this.transactions = transactions;
        this.users = users;
        this.orders = orders;
        this.carts = carts;
        this.products = products;
        this.refunds = refunds;
        this.meterRegistry = meterRegistry;
    }

    private RefundRepository refunds() {
        if (refunds == null) {
            throw new IllegalStateException(
                    "RefundRepository 未注入 — Spring 容器应注入完整构造;"
                    + "历史 4 参构造只用于非退款测试场景");
        }
        return refunds;
    }

    // ----- create -----

    public OrderResponse create(String userId) {
        return create(userId, "wechat");
    }

    /**
     * @param paymentMethod 支付渠道 — 留 metric tag 用。当前单渠道(微信小程序),暂不持久化到
     *                      Order document(Sprint 3 接入真实支付时再加 {@code paymentMethod}
     *                      字段 + Mongo migration);只用于埋 {@code orders.created} 计数。
     */
    public OrderResponse create(String userId, String paymentMethod) {
        return create(userId, paymentMethod, null);
    }

    /**
     * fix-order-amount-contract:购物车路径建单,新增 {@code shippingMethod} 参数
     * (design.md 决策 1)。
     *
     * @param shippingMethod 配送方式({@link OrderPricing#SHIPPING_FREE}/{@code SF}/{@code ZTO});
     *                       {@code null}/未识别值按 FREE 兜底,不拒绝建单
     */
    public OrderResponse create(String userId, String paymentMethod, String shippingMethod) {
        return transactions.execute(() -> createFromCart(userId, paymentMethod, shippingMethod));
    }

    private OrderResponse createFromCart(String userId, String paymentMethod, String shippingMethod) {
        Cart cart = carts.findById(userId)
                .map(d -> new com.seafood.order.domain.Cart(d.getUserId(), d.getItems(), d.getUpdatedAt()))
                .orElseThrow(() -> new DomainException("购物车为空"));
        cart.requireNonEmptySelected();

        // 存在性/上架校验范围 = 购物车全量行(含未勾选),与建单/扣减范围
        // (仅勾选行)分开 —— 修复 review 发现的收窄回归:pre-diff(ade2df2)对
        // 全量 cart items 跑 findAllById + size-mismatch 校验,selected 过滤
        // 只发生在后面的建单循环里;本次重构一度把 selected 过滤提前到了存在性
        // 校验之前,导致"购物车里有个未勾选的已下架/已删商品"从"整单建不了"
        // 静默退化为"直接忽略该行、照常下单"。这里显式拆两份 line 列表恢复原语义。
        List<LineItem> allLines = cart.items().stream()
                .map(ci -> new LineItem(ci.productId(), ci.quantity()))
                .toList();
        List<LineItem> selectedLines = cart.items().stream()
                .filter(CartItem::selected)
                .map(ci -> new LineItem(ci.productId(), ci.quantity()))
                .toList();
        // 1) + 2):逐行校验存在/上架/库存 + 扣减(design.md Gap 2 / D3 共享 helper,
        // 与 create(userId, items) 的 explicit-items 路径共用同一份实现)
        List<OrderItem> items = validateAndDecrementLines(allLines, selectedLines);

        // 3) 持久化订单
        OrderResponse response = persistOrder(userId, items, shippingMethod);

        removePurchased(userId, cart.updatedAt(), selectedLines.stream().map(LineItem::productId).toList());
        recordOrderCreatedMetric(paymentMethod);

        return response;
    }

    /**
     * mp-backend-contract-gaps Task 2a(design.md Gap 2 / D3):显式 items 直接购买建单,
     * 绕开购物车。{@code items} 为 {@code null}/空 → 回退到现有购物车路径(未变);
     * 非空 → 复用与购物车路径完全相同的逐行校验/扣减 helper 建单,全程不读也不清购物车。
     *
     * @param items 直接购买的行(productId + quantity);null/empty 回退 create(userId)
     */
    public OrderResponse create(String userId, List<CartItemRequest> items) {
        return create(userId, items, null);
    }

    /**
     * fix-order-amount-contract:直接购买路径同样接收 {@code shippingMethod}(design.md
     * 决策 1 + 风险清单——此前该路径不带 shippingMethod,缺省按 FREE 兜底,与 mp 默认选中项一致)。
     */
    public OrderResponse create(String userId, List<CartItemRequest> items, String shippingMethod) {
        return transactions.execute(() -> createFromItems(userId, items, shippingMethod));
    }

    private OrderResponse createFromItems(String userId, List<CartItemRequest> items, String shippingMethod) {
        if (items == null || items.isEmpty()) {
            return createFromCart(userId, "wechat", shippingMethod);
        }
        List<LineItem> lines = items.stream()
                .map(req -> new LineItem(req.productId(), req.quantity()))
                .toList();
        // explicit-items 路径没有 selected 概念——请求体里的每一行都隐含"已选中",
        // 所以存在性校验范围与建单范围是同一份 list(不像 cart 路径需要拆两份)。
        List<OrderItem> orderItems = validateAndDecrementLines(lines, lines);
        OrderResponse response = persistOrder(userId, orderItems, shippingMethod);
        recordOrderCreatedMetric("wechat");
        return response;
    }

    /**
     * mp-backend-contract-gaps Task 2a(design.md Gap 2 / D3):cart 路径与 explicit-items
     * 直接购买路径共用的"逐行校验商品存在/上架/库存 + 扣减"实现,避免两份"商品不存在/
     * 已下架/库存不足"校验逻辑拷贝。
     *
     * <p>存在性校验范围({@code existenceCheckLines})与建单/扣减范围
     * ({@code linesToBuild})故意拆成两个参数 —— pre-diff(ade2df2)行为是:cart 路径的
     * "商品不存在或已下架"校验跑在全量 cart items(含未勾选)上,只有后面建 OrderItem
     * 才按 selected 过滤。explicit-items 路径没有 selected 概念,两个参数传同一份 list
     * 即可(见调用方)。
     *
     * @param existenceCheckLines 用于 {@code products.findAllById} + size-mismatch 校验
     *                            "商品不存在或已下架"的行集合;cart 路径传全量 cart items,
     *                            explicit-items 路径传请求体原始行
     * @param linesToBuild 实际建 OrderItem + 扣库存的行集合;cart 路径传 selected=true 的
     *                     子集,explicit-items 路径与 existenceCheckLines 相同
     * @return 校验通过且库存已扣减的 OrderItem 列表,顺序与 linesToBuild 一致
     */
    private List<OrderItem> validateAndDecrementLines(
            List<LineItem> existenceCheckLines, List<LineItem> linesToBuild) {
        // 1) 拉所有商品 → 快照 + 校验存在/上架(范围 = existenceCheckLines,cart 路径下
        // 是全量购物车行,不受 selected 过滤影响 —— 这是本次修复恢复的 pre-diff 语义)
        List<String> productIds = existenceCheckLines.stream().map(LineItem::productId).toList();
        List<com.seafood.product.infra.ProductDocument> docs = products.findAllById(productIds);
        if (docs.size() != new java.util.HashSet<>(productIds).size()) {
            throw new DomainException("商品不存在或已下架");
        }
        java.util.Map<String, com.seafood.product.infra.ProductDocument> byId = new java.util.HashMap<>();
        for (var d : docs) byId.put(d.getId(), d);

        List<OrderItem> items = new ArrayList<>();
        for (LineItem line : linesToBuild) {
            var pd = byId.get(line.productId());
            if (pd == null) {
                throw new DomainException("商品不存在:" + line.productId());
            }
            if (pd.getStatus() != com.seafood.product.domain.ProductStatus.ACTIVE) {
                throw new DomainException("商品已下架:" + pd.getName());
            }
            if (pd.getStock() < line.quantity()) {
                throw new DomainException("库存不足:" + pd.getName() + " (剩余 " + pd.getStock() + ")");
            }
            items.add(new OrderItem(pd.getId(), pd.getName(), pd.getPrice(), line.quantity()));
        }

        // 其他请求可能在商品校验后抢先扣减。只退回已确认扣减的行。
        List<OrderItem> reserved = new ArrayList<>();
        try {
            for (OrderItem item : items) {
                if (products.reserveStock(item.productId(), item.quantity()) != 1) {
                    throw new DomainException("库存不足或商品已下架:" + item.productName());
                }
                reserved.add(item);
            }
        } catch (RuntimeException failure) {
            if (!transactions.enabled()) restoreStock(reserved);
            throw failure;
        }
        return items;
    }

    /**
     * cart 路径 / explicit-items 路径共用:持久化订单。埋点故意不在这里做 —— cart 路径
     * 需要在"持久化"和"记 metric"之间插入"清空 cart"(恢复 pre-diff 顺序:持久化 →
     * 清 cart → 埋点),见 {@link #recordOrderCreatedMetric}。
     */
    private OrderResponse persistOrder(String userId, List<OrderItem> items, String shippingMethod) {
        return persistOrder(userId, items, shippingMethod, null, null);
    }

    private OrderResponse persistOrder(String userId, List<OrderItem> items, String shippingMethod,
                                       ShippingAddress address, String remark) {
        // fix-order-amount-contract:运费 + 优惠权威计算在此(design.md 决策 1)——
        // 绝不信任客户端传入的金额,totalAmount 完全由后端从 items + shippingMethod 算出。
        BigDecimal subtotal = items.stream().map(OrderItem::subtotal).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal shippingFee = OrderPricing.shippingFeeFor(shippingMethod);
        BigDecimal discount = OrderPricing.discountFor(subtotal);
        BigDecimal total = subtotal.add(shippingFee).subtract(discount);

        Instant now = Instant.now();
        // mp-09 路线图 4.20:预计送达时间 = now + 24h。海鲜商品配送时效约定(本仓库仅单卖家内部运营,
        // 无外部承运商,delivery SLA 由 admin 配置后此处读配置,先写死 24h)。
        Instant estimatedDelivery = now.plus(Duration.ofHours(24));
        Order order = new Order(null, userId, items, subtotal, shippingFee, discount, total,
                new OrderStatus.Pending(), null, null, null, estimatedDelivery, now, now, address, remark, shippingMethod, null);
        OrderDocument saved = orders.save(OrderMapper.toDocument(order));
        return OrderResponse.from(OrderMapper.toDomain(saved));
    }

    /**
     * 业务埋点(PR #3 3.3):下单成功(库存已扣 + 订单已落库)后累加。失败路径
     * (库存不足/商品下架/购物车空)在 validateAndDecrementLines 内早 throw 处退出,
     * 不递增。paymentMethod tag 无值默认 "wechat"(本期单渠道);
     * Sprint 3 多支付接入后这里扩展为枚举校验。
     */
    private void recordOrderCreatedMetric(String paymentMethod) {
        String method = (paymentMethod == null || paymentMethod.isBlank()) ? "wechat" : paymentMethod;
        transactions.afterCommit(() -> meterRegistry.counter("orders.created", "paymentMethod", method).increment());
    }

    /** 先按登录用户校验地址、购物车和数量，所有检查通过后才扣库存。 */
    public OrderResponse checkout(UserPrincipal me, CreateOrderRequest body) {
        return transactions.execute(() -> checkoutSelected(me, body));
    }

    private OrderResponse checkoutSelected(UserPrincipal me, CreateOrderRequest body) {
        if (body.addressId() == null || body.addressId().isBlank()) {
            throw new DomainException("请选择收货地址");
        }
        var address = users.getOwnAddress(me, body.addressId());
        var snapshot = new ShippingAddress(address.id(), address.name(), address.phone(),
                address.province(), address.city(), address.district(), address.detail());
        String remark = body.remark() == null || body.remark().isBlank() ? null : body.remark().strip();
        String method = body.shippingMethod() == null ? OrderPricing.SHIPPING_FREE : body.shippingMethod();
        if (!List.of(OrderPricing.SHIPPING_FREE, OrderPricing.SHIPPING_SF, OrderPricing.SHIPPING_ZTO).contains(method)) {
            throw new DomainException("配送方式无效，请重新选择");
        }

        String userId = me.getId();
        boolean implicitCart = body.items() == null || body.items().isEmpty();
        if (implicitCart && body.fromCart() != null) throw new DomainException("请勾选要购买的商品");
        var cart = implicitCart || Boolean.TRUE.equals(body.fromCart())
                ? carts.findById(userId).orElseThrow(() -> new DomainException("购物车为空"))
                : null;
        List<LineItem> lines = implicitCart
                ? cart.getItems().stream().filter(CartItem::selected)
                        .map(it -> new LineItem(it.productId(), it.quantity())).toList()
                : body.items().stream().map(it -> new LineItem(it.productId(), it.quantity())).toList();
        if (lines.isEmpty()) throw new DomainException("请勾选要购买的商品");
        List<String> ids = lines.stream().map(LineItem::productId).distinct().toList();
        if (ids.size() != lines.size()) throw new DomainException("订单中有重复商品");
        if (cart != null) {
            var current = cart.getItems().stream().map(it -> new LineItem(it.productId(), it.quantity())).toList();
            if (!current.containsAll(lines)) throw new DomainException("购物车已变更，请返回购物车重新确认");
        }
        List<OrderItem> items = validateAndDecrementLines(lines, lines);
        OrderResponse order = persistOrder(userId, items, method, snapshot, remark);
        if (cart != null) removePurchased(userId, cart.getUpdatedAt(), ids);
        recordOrderCreatedMetric("wechat");
        return order;
    }

    // 副本集下清理失败回滚整单。单机模式无法撤销已保存的订单，记录异常并避免客户端重复提交。
    private void removePurchased(String userId, Instant cartUpdatedAt, List<String> ids) {
        try {
            if (carts.removePurchased(userId, cartUpdatedAt, ids) == 0) {
                if (transactions.enabled()) throw new DomainException("购物车已变更，请刷新后重新结算");
                meterRegistry.counter("orders.cart.cleanup.skipped").increment();
            }
        } catch (org.springframework.dao.DataAccessException failure) {
            if (transactions.enabled()) throw failure;
            meterRegistry.counter("orders.cart.cleanup.failed").increment();
        }
    }

    private record LineItem(String productId, int quantity) {}

    // ----- list -----

    /** 管理端在分页前完成筛选。精确订单号查询走主键索引。 */
    public Page<OrderResponse> listForAdmin(String status, String orderId, Pageable pageable) {
        return adminOrders(status, orderId, pageable).map(d -> OrderResponse.from(OrderMapper.toDomain(d)).summary());
    }

    private Page<OrderDocument> adminOrders(String status, String orderId, Pageable pageable) {
        if (currentRole() != Role.ADMIN) throw new NotFoundException("无权查看订单");
        String filter = status == null || status.isBlank() ? null : OrderStatus.of(status).code();
        Page<OrderDocument> page;
        if (orderId != null && !orderId.isBlank()) {
            var found = orders.findById(orderId.strip())
                    .filter(doc -> filter == null || filter.equals(doc.getStatus()));
            page = new PageImpl<>(pageable.getOffset() == 0 ? found.stream().toList() : List.of(),
                    pageable, found.isPresent() ? 1 : 0);
        } else {
            page = filter == null ? orders.findAll(pageable) : orders.findByStatus(filter, pageable);
        }
        return page;
    }

    public Page<OrderResponse> list(String requestedUserId, Pageable pageable) {
        boolean isAdmin = currentRole() == Role.ADMIN;
        String effectiveUserId = isAdmin
                ? (requestedUserId == null || requestedUserId.isBlank() ? null : requestedUserId)
                : currentUserId();
        Page<OrderDocument> page = (isAdmin && effectiveUserId == null)
                ? orders.findAll(pageable)
                : orders.findByUserId(effectiveUserId, pageable);
        List<OrderResponse> mapped = page.getContent().stream()
                .map(OrderMapper::toDomain)
                .map(OrderResponse::from)
                .toList();
        return new PageImpl<>(mapped, pageable, page.getTotalElements());
    }

    /**
     * 路线图 4.11 — 按状态分页列退款单(ad-06 列表)。BFF controller 不再
     * 直接访问 RefundRepository(违反 BFF 边界 + controllers 禁 *Repository
     * 依赖),由本服务层封装。
     *
     * <p>status 缺省 → 全量;UI 通常传 REQUESTED(待审)/ APPROVED / REJECTED。
     * 默认按 updatedAt 倒序(最新操作在前)。
     */
    public Page<RefundResponse> listRefunds(String status, Pageable pageable) {
        return listRefunds(status, null, pageable);
    }

    public Page<RefundResponse> listRefunds(String status, String orderId, Pageable pageable) {
        if (orderId != null && !orderId.isBlank()) {
            var related = (status == null || status.isBlank())
                    ? refunds.findByOrderId(orderId, pageable)
                    : refunds.findByOrderIdAndStatus(orderId, status, pageable);
            return related.map(d -> RefundResponse.from(RefundMapper.toDomain(d)));
        }
        Page<RefundDocument> page = (status == null || status.isBlank())
                ? refunds.findAll(pageable)
                : refunds.findByStatus(status, pageable);
        return page.map(d -> RefundResponse.from(RefundMapper.toDomain(d)));
    }

    // ----- ship / cancel(状态机)-----

    public OrderResponse ship(String orderId) {
        return ship(orderId, null, null);
    }

    private OrderTracking tracking(String carrier, String trackingNumber) {
        boolean hasCarrier = carrier != null && !carrier.isBlank();
        boolean hasNumber = trackingNumber != null && !trackingNumber.isBlank();
        if (hasCarrier != hasNumber) throw new DomainException("请同时填写承运商和物流单号");
        if (!hasCarrier) return null;
        return new OrderTracking(carrier.strip(), trackingNumber.strip(),
                List.of(new com.seafood.order.domain.TrackingEvent(Instant.now(), "SHIPPED", "", "已发货")));
    }

    public OrderResponse ship(String orderId, String carrier, String trackingNumber) {
        return shipOne(orderId, tracking(carrier, trackingNumber));
    }

    private OrderResponse shipOne(String orderId, OrderTracking tracking) {
        return transactions.execute(() -> {
            Order previous = load(orderId);
            Order shipped = previous.markShipped(Instant.now());
            if (tracking != null) shipped = shipped.attachTracking(tracking);
            return persistShipment(previous, shipped);
        });
    }

    public OrderResponse addTracking(String orderId, String carrier, String trackingNumber) {
        OrderTracking tracking = tracking(carrier, trackingNumber);
        if (tracking == null) throw new DomainException("请填写承运商和物流单号");
        return transactions.execute(() -> {
            Order order = load(orderId);
            if (!(order.status() instanceof OrderStatus.Shipped) || order.tracking() != null) {
                throw new DomainException("仅已发货且没有物流记录的订单允许补录");
            }
            return persistShipment(order, order.attachTracking(tracking));
        });
    }

    private OrderResponse persistShipment(Order previous, Order shipped) {
        if (orders.shipIfUntracked(previous.id(), previous.status().code(), shipped.tracking(),
                shipped.updatedAt()) != 1) {
            throw new DomainException("订单状态或物流已变更，请刷新后再试");
        }
        return OrderResponse.from(shipped);
    }

    /** 整批参数先校验，再逐单独立提交。单笔业务失败不影响其它订单。 */
    public com.seafood.bff.admin.dto.BatchShipResponse batchShip(
            List<String> orderIds, String carrier, String trackingNumber) {
        List<String> success = new ArrayList<>();
        List<com.seafood.bff.admin.dto.BatchShipResponse.FailedItem> failed = new ArrayList<>();
        OrderTracking tracking = tracking(carrier, trackingNumber);
        if (orderIds.stream().distinct().count() != orderIds.size()) throw new DomainException("订单号重复");
        for (String orderId : orderIds) {
            try {
                shipOne(orderId, tracking);
                success.add(orderId);
            } catch (NotFoundException | DomainException e) {
                failed.add(new com.seafood.bff.admin.dto.BatchShipResponse.FailedItem(
                        orderId, e instanceof NotFoundException ? "订单不存在" : e.getMessage()));
            }
        }
        return com.seafood.bff.admin.dto.BatchShipResponse.of(success, failed);
    }

    public OrderResponse cancel(String orderId, String reason) {
        return transactions.execute(() -> cancelAndRestock(orderId, reason));
    }

    private OrderResponse cancelAndRestock(String orderId, String reason) {
        Order o = loadVisibleOrder(orderId);
        Order next = o.cancel(reason, Instant.now());
        OrderResponse resp = persistStatus(o, next);
        restoreStock(o.items());

        // 业务埋点(PR #3 3.4):取消成功时累加。reason 规范化到低基数白名单
        // (user / timeout / admin)— 其他输入(空 / 随意字符串)归到 "other",防止
        // 用户/攻击者在 reason 里塞高基数字符串污染 PromQL 时间序列。
        String tag = normalizeCancelReason(reason);
        transactions.afterCommit(() -> meterRegistry.counter("orders.cancelled", "reason", tag).increment());
        return resp;
    }

    public OrderResponse markPaid(String orderId) {
        Order o = load(orderId);
        Order next = o.markPaid(Instant.now());
        OrderResponse resp = persistStatus(o, next);

        // 业务埋点(PR #3 3.5):支付成功时累加。paymentMethod tag 暂固定 "wechat"
        // (本期单渠道,订单创建时无 paymentMethod 字段 — Sprint 3 接入真实支付再
        // 扩展);amountBucket 由 OrderMetrics.bucketize(design §ADR-OQ3 几何 4 档)
        // 计算 — 严格低基数标签白名单。
        String amountBucket = OrderMetrics.bucketize(next.totalAmount());
        meterRegistry.counter("orders.paid",
                        "paymentMethod", "wechat",
                        "amountBucket", amountBucket)
                .increment();
        return resp;
    }

    // ----- 1.4 / 1.5 sprint-1-closure: 3 新增 customer-side 状态机操作 -----

    /**
     * sprint-1-closure 1.4 — 客户确认收货(SHIPPED → COMPLETED)。
     * 状态机检查见 {@link OrderAction#CONFIRM_RECEIVE};埋点 {@code orders.completed}。
     */
    public OrderResponse confirmReceive(String orderId) {
        return transactions.execute(() -> completeOrder(orderId));
    }

    private OrderResponse completeOrder(String orderId) {
        Order o = load(orderId);
        if (!OrderAction.CONFIRM_RECEIVE.isAllowedFrom(o.status())) {
            throw new DomainException("Only SHIPPED orders can be confirmed received: current "
                    + o.status().code());
        }
        Order next = o.markCompleted(Instant.now());
        OrderResponse resp = persistStatus(o, next);
        transactions.afterCommit(() -> meterRegistry.counter("orders.completed").increment());
        return resp;
    }

    /**
     * sprint-1-closure 1.4 — 客户再次购买(从终态订单重建 cart items)。无状态变更,
     * 仅返回一组 {@code CartItem} 给前端用,前端自己 addToCart。埋点 {@code orders.rebuy}。
     */
    public List<CartItemResponse> rebuy(String orderId) {
        Order o = loadVisibleOrder(orderId);
        if (!OrderAction.REBUY.isAllowedFrom(o.status())) {
            throw new DomainException("Cannot rebuy order in status " + o.status().code());
        }
        meterRegistry.counter("orders.rebuy").increment();
        return o.items().stream()
                .map(it -> new CartItemResponse(
                        it.productId(), it.quantity(), true, Instant.now()))
                .toList();
    }

    /** 一张待发货订单只记录第一次提醒，不覆盖已更新的物流或退款状态。 */
    public void remindShip(String orderId) {
        Order order = loadVisibleOrder(orderId);
        if (!OrderAction.REMIND_SHIP.isAllowedFrom(order.status())) {
            throw new DomainException("仅待发货订单可以提醒发货");
        }
        if (order.shipReminderAt() != null) return;
        if (orders.recordShipReminder(orderId, Instant.now()) == 1) {
            meterRegistry.counter("orders.remind_ship").increment();
        } else if (!(loadVisibleOrder(orderId).status() instanceof OrderStatus.Paid)) {
            throw new DomainException("订单状态已变更，请刷新后查看");
        }
    }

    /**
     * sprint-1-closure 1.3 — 统一的 customer-side 状态机入口。检查 ownership /
     * 当前状态合法性 → 路由到对应业务方法 → 埋点。Controller 后续可以全部改用本方法
     * 取代 4 个分散调用;现存 cancel/markPaid/getTracking 仍保留向后兼容。
     */
    public OrderResponse transition(String orderId, OrderAction action) {
        // 1) 鉴权 + 加载(防 enumeration:非主且非 admin 返 404)
        Order o = load(orderId);
        boolean isAdmin = currentRole() == Role.ADMIN;
        if (!isAdmin && !o.userId().equals(currentUserId())) {
            throw new NotFoundException("订单不存在:" + orderId);
        }
        // 2) 状态机检查
        if (!action.isAllowedFrom(o.status())) {
            throw new DomainException("Action " + action + " not allowed from status "
                    + o.status().code());
        }
        // 3) 路由
        return switch (action) {
            case CANCEL -> cancel(orderId, "user");
            case PAY -> markPaid(orderId);
            case CONFIRM_RECEIVE -> confirmReceive(orderId);
            case REBUY -> {
                rebuy(orderId);
                // REBUY 不改 state,返当前 order
                yield OrderResponse.from(load(orderId));
            }
            case REFUND -> {
                // 复用 requestRefund(amount, reason) 路径,reason 用 action 标签
                RefundResponse rr = requestRefund(orderId, o.totalAmount(), "customer:" + action);
                yield OrderResponse.from(load(orderId));
            }
            case REMIND_SHIP -> {
                remindShip(orderId);
                yield OrderResponse.from(load(orderId));
            }
        };
    }

    /**
     * 把 {@code reason} 字符串规范化到低基数白名单 4 档。空白或不在白名单的归 "other",
     * 防止任意字符串污染 PromQL series 数量。
     */
    private static String normalizeCancelReason(String reason) {
        if (reason == null) return "other";
        String r = reason.trim();
        if (r.isEmpty()) return "other";
        if (r.equalsIgnoreCase("user")) return "user";
        if (r.equalsIgnoreCase("timeout")) return "timeout";
        if (r.equalsIgnoreCase("admin")) return "admin";
        return "other";
    }

    // ----- 跨模块只读(BFF 用)-----

    public OrderResponse get(String orderId) {
        return detail(load(orderId));
    }

    /**
     * 路线图 4.2:返回订单物流(GET /api/orders/{id}/tracking)。{@code Order.tracking}
     * 在 SHIPPED 之后才挂值,所以 PENDING / PAID / CANCELLED 订单会返回 null(JSON 200,null
     * 字段),不是 404;只有订单本身不存在才 404。
     *
     * <p>鉴权:CUSTOMER 只能查自己单(否则 404 不暴露存在性);ADMIN 查任意。
     * 鉴权失败抛 NotFoundException(与 order not-found 同样语义,防 enumeration)。
     */
    public OrderTracking getTracking(String orderId) {
        return loadVisibleOrder(orderId).tracking();
    }

    public OrderResponse getVisibleOrder(String orderId) {
        return detail(loadVisibleOrder(orderId));
    }

    // 只在订单详情查询最后一次申请。拒绝后订单上的活动 refundId 已清空。
    private OrderResponse detail(Order order) {
        if (order.status() instanceof OrderStatus.Pending || order.status() instanceof OrderStatus.Cancelled) {
            return OrderResponse.from(order);
        }
        RefundResponse latest = refunds().findFirstByOrderIdOrderByCreatedAtDescIdDesc(order.id())
                .map(RefundMapper::toDomain).map(RefundResponse::from).orElse(null);
        return OrderResponse.from(order, latest);
    }

    private Order loadVisibleOrder(String orderId) {
        Order o = load(orderId);
        boolean isAdmin = currentRole() == Role.ADMIN;
        if (!isAdmin && !o.userId().equals(currentUserId())) {
            // 鉴权失败:对外表现为订单不存在
            throw new NotFoundException("订单不存在:" + orderId);
        }
        return o;
    }

    public long countCreatedSince(Instant from) {
        return orders.countByCreatedAtGreaterThanEqual(from);
    }

    public long countAwaitingShipment() {
        return orders.countByStatus("PAID");
    }

    public SalesSummary salesSince(Instant from) {
        // $group 的结果为零行或一行。Spring Data AOT 对聚合查询生成列表返回值。
        var rows = orders.salesSince(from, SalesSummary.STATUSES);
        return rows.isEmpty() ? SalesSummary.EMPTY : rows.getFirst();
    }

    // ----- 4.7 / 4.8 退款(Refund 生命周期)-----

    /**
     * 4.7:mp 端申请退款。校验:
     * <ul>
     *   <li>订单存在(否则 NotFoundException)</li>
     *   <li>当前用户是订单主或 ADMIN(否则 NotFoundException 防 enumeration — 跟 tracking 同策略)</li>
     *   <li>订单状态允许申请退款(PAID / SHIPPED / COMPLETED 之一;PENDING 未付款,REFUNDING
     *       已有进行中的退款单,REFUNDED / CANCELLED 终态不可申请)</li>
     *   <li>该订单没有未决(REQUESTED)退款单(否则 DomainException — 同单不允许重复申请)</li>
     *   <li>{@code amount} 严格 > 0 且 ≤ {@code Order.totalAmount}(防止超额退款;Refund 构造器
     *       内部还会再校验 > 0 一次)</li>
     *   <li>{@code reason} 非空且 ≤ 200 字符(Refund 构造器内部校验)</li>
     * </ul>
     * 成功路径:创建 Refund(REQUESTED) → Order 转 REFUNDING → 持久化两者。
     * 失败路径:任何校验失败抛 DomainException / NotFoundException,事务未启用不产生副作用。
     */
    public RefundResponse requestRefund(String orderId, BigDecimal amount, String reason) {
        return transactions.execute(() -> createRefund(orderId, amount, reason));
    }

    private RefundResponse createRefund(String orderId, BigDecimal amount, String reason) {
        Order o = load(orderId);

        // 鉴权:非订单主且非 ADMIN → 对外表现为订单不存在
        boolean isAdmin = currentRole() == Role.ADMIN;
        if (!isAdmin && !o.userId().equals(currentUserId())) {
            throw new NotFoundException("订单不存在:" + orderId);
        }

        // 状态校验:PENDING / REFUNDING / REFUNDED / CANCELLED 不允许申请
        if (!(o.status() instanceof OrderStatus.Paid
                || o.status() instanceof OrderStatus.Shipped
                || o.status() instanceof OrderStatus.Completed)) {
            throw new DomainException("当前订单状态不允许申请退款:" + o.status().code());
        }

        // 金额校验
        if (amount == null || amount.signum() <= 0) {
            throw new DomainException("退款金额必须大于 0");
        }
        if (amount.compareTo(o.totalAmount()) > 0) {
            throw new DomainException("退款金额不能超过订单总额:" + o.totalAmount());
        }

        if (reason == null || reason.isBlank()) throw new DomainException("请填写退款原因");
        if (refunds().existsByOrderIdAndStatus(orderId, "REQUESTED")) {
            throw new DomainException("该订单已有进行中的退款申请");
        }

        Instant now = Instant.now();
        Refund refund = new Refund(
                null, orderId, o.userId(), amount, reason.strip(),
                new com.seafood.order.domain.RefundStatus.Requested(),
                now, now, o.status().code(), null);
        Order next = o.markRefunding(now);
        RefundDocument savedRefund = refunds().save(RefundMapper.toDocument(refund));
        updateRefundOrder(o, next.attachRefundId(savedRefund.getId()),
                () -> refunds().deleteByIdAndStatus(savedRefund.getId(), "REQUESTED"));

        return RefundResponse.from(RefundMapper.toDomain(savedRefund));
    }

    /**
     * 4.8:admin 同意退款。校验:Refund 存在(否则 404) + 当前状态 REQUESTED(否则 409)。
     * 成功路径:Refund REQUESTED → APPROVED + Order REFUNDING → REFUNDED,持久化两者。
     */
    public RefundResponse approveRefund(String refundId) {
        return transactions.execute(() -> approveAndUpdateOrder(refundId));
    }

    private RefundResponse approveAndUpdateOrder(String refundId) {
        Refund r = loadRefund(refundId);

        // 优先校验 Refund 状态(早返回,不依赖 Order 加载)—
        // 已批准/已拒绝的退款单直接 409,不抛 NotFoundException(order 可能在别处未就绪)。
        if (!(r.status() instanceof RefundStatus.Requested)) {
            throw new DomainException("退款单状态非 REQUESTED,无法重复同意:当前 " + r.status().code());
        }

        Order o = load(r.orderId());
        if (o.refundId() != null && !o.refundId().equals(r.id())) {
            throw new DomainException("该退款单已不是当前申请，请刷新");
        }

        // 防御:Order 状态与 Refund 状态应一致(REFUNDING)
        if (!(o.status() instanceof OrderStatus.Refunding)) {
            throw new DomainException("订单状态非 REFUNDING,无法同意退款:" + o.status().code());
        }

        Instant now = Instant.now();
        Refund approved = r.approve(now);
        reviewRefund(r, approved, o, o.markRefunded(now));
        // 发货前整单退款可以立即回补，已发出和部分退款需核实实物。
        if ("PAID".equals(r.originalOrderStatus()) && r.amount().compareTo(o.totalAmount()) == 0) {
            restoreStock(o.items());
        }

        // 业务埋点(4.9):admin 同意退款时累加。paymentMethod 暂固定 "wechat"
        // (本期单渠道,Refund 实体未带 paymentMethod 字段 — Sprint 3 接入真实
        // 退款渠道再扩展);amountBucket 复用 OrderMetrics.bucketize(订单金额,4 档
        // 几何分桶 — 严格低基数标签白名单,设计同 orders.paid)。
        String amountBucket = OrderMetrics.bucketize(o.totalAmount());
        transactions.afterCommit(() -> meterRegistry.counter("orders.refunded",
                        "paymentMethod", "wechat",
                        "amountBucket", amountBucket)
                .increment());

        return RefundResponse.from(approved);
    }

    /** 拒绝退款时保存审核意见，恢复申请前的履约状态。 */
    public RefundResponse rejectRefund(String refundId, String reason) {
        return transactions.execute(() -> rejectAndRestoreOrder(refundId, reason));
    }

    private RefundResponse rejectAndRestoreOrder(String refundId, String reason) {
        if (reason != null && reason.length() > 200) {
            throw new DomainException("拒绝原因超过 200 字符上限");
        }
        Refund r = loadRefund(refundId);
        Order o = load(r.orderId());
        if (o.refundId() != null && !o.refundId().equals(r.id())) {
            throw new DomainException("该退款单已不是当前申请，请刷新");
        }

        if (!(o.status() instanceof OrderStatus.Refunding)) {
            throw new DomainException("订单状态非 REFUNDING,无法拒绝退款:" + o.status().code());
        }

        Instant now = Instant.now();
        if (reason == null || reason.isBlank()) throw new DomainException("请填写拒绝原因");
        Refund rejected = r.reject(now, reason.strip());
        Order rolledBack = o.markRefundRejected(r.originalOrderStatus(), now);
        reviewRefund(r, rejected, o, rolledBack);
        return RefundResponse.from(rejected);
    }

    private void reviewRefund(Refund request, Refund decision, Order order, Order next) {
        // 先争取本次申请的唯一审核权。另一个同意或拒绝请求不能写订单、回补库存或计数。
        if (refunds().updateStatusIfCurrent(request.id(), "REQUESTED", decision.status().code(),
                decision.rejectReason(), decision.updatedAt()) != 1) {
            throw new DomainException("退款状态已变更，请刷新后再试");
        }
        updateRefundOrder(order, next, () -> refunds().updateStatusIfCurrent(request.id(),
                decision.status().code(), "REQUESTED", request.rejectReason(), request.updatedAt()));
    }

    private void updateRefundOrder(Order previous, Order next, Runnable undoRefundWrite) {
        try {
            if (orders.updateRefundIfCurrent(previous.id(), previous.status().code(), previous.refundId(),
                    next.status().code(), next.refundId(), next.updatedAt()) != 1) {
                throw new DomainException("订单状态已变更，请刷新后再试");
            }
        } catch (RuntimeException failure) {
            if (!transactions.enabled()) {
                // 单机模式只撤销本次退款写入。写入结果不确定时先回读，避免撤销已生效的审核。
                try {
                    if (failure instanceof DomainException || orders.findById(previous.id())
                            .filter(d -> previous.status().code().equals(d.getStatus())
                                    && Objects.equals(previous.refundId(), d.getRefundId()))
                            .isPresent()) {
                        undoRefundWrite.run();
                    }
                } catch (RuntimeException compensationFailure) {
                    failure.addSuppressed(compensationFailure);
                }
            }
            throw failure;
        }
    }

    private Refund loadRefund(String refundId) {
        return refunds().findById(refundId)
                .map(RefundMapper::toDomain)
                .orElseThrow(() -> new NotFoundException("退款单不存在:" + refundId));
    }

    /** 用于 BFF topProducts 聚合;Phase 1 拉最近 500 单,生产应换 Mongo aggregation pipeline。 */
    public List<OrderResponse> findRecent(int limit) {
        var docs = orders.findTop500ByOrderByCreatedAtDesc();
        int n = Math.min(limit, docs.size());
        return docs.subList(0, n).stream()
                .map(OrderMapper::toDomain)
                .map(OrderResponse::from)
                .toList();
    }

    /**
     * 4.15:导出最近 N 单为 RFC 4180 CSV(ad-05「导出」按钮,Controller 已加 UTF-8 BOM)。
     *
     * <p>列:订单号 / 用户 ID / 金额(元) / 状态 / 取消原因 / 创建时间 / 更新时间。
     * 物流不在 CSV 内(嵌套结构 Excel 不友好)— ad-06 详情页看。
     *
     * <p>复用 {@link #findRecent(int)} 同一查询路径(findTop500ByOrderByCreatedAtDesc),
     * 与 findRecent 的"500 上限"生产 TODO 同步 — 真要做全量导出应换 Mongo aggregation
     * pipeline + 游标分批。
     *
     * <p>CSV 转义规则(RFC 4180):字段包含 {@code ,} / {@code "} / 换行时,整个字段
     * 用双引号包裹,字段内双引号用 {@code ""} 转义。本方法走集中 helper {@link Csv#text(String)}
     * 避免散落判断。
     */
    public String exportRecentOrdersAsCsv(int limit) {
        return ordersCsv(orders.findTop500ByOrderByCreatedAtDesc(), limit);
    }

    public String exportFilteredOrdersAsCsv(String status, String orderId, int limit) {
        var page = PageRequest.of(0, limit, Sort.by(Sort.Direction.DESC, "createdAt", "id"));
        return ordersCsv(adminOrders(status, orderId, page).getContent(), limit);
    }

    private String ordersCsv(List<OrderDocument> docs, int limit) {
        int n = Math.min(limit, docs.size());

        StringBuilder sb = new StringBuilder(256 + n * 80);
        sb.append("订单号,用户ID,金额(元),状态,取消原因,创建时间,更新时间\n");
        for (int i = 0; i < n; i++) {
            var d = docs.get(i);
            sb.append(Csv.text(d.getId())).append(',')
              .append(Csv.text(d.getUserId())).append(',')
              .append(d.getTotalAmount() == null ? "" : d.getTotalAmount().toPlainString()).append(',')
              .append(Csv.text(d.getStatus())).append(',')
              .append(Csv.text(d.getCancelReason())).append(',')
              .append(d.getCreatedAt() == null ? "" : d.getCreatedAt().toString()).append(',')
              .append(d.getUpdatedAt() == null ? "" : d.getUpdatedAt().toString()).append('\n');
        }
        return sb.toString();
    }

    /**
     * 4.14:渲染拣货单为可打印 HTML(浏览器 Ctrl+P 另存 PDF)。本期 HTML 兜底,
     * 见 {@code AdminOrderController.printPicklist} javadoc 决策说明。
     * 包含字段:订单号 / 用户 ID / 下单收货快照和订单备注
     * / 商品行(name × qty,小计)/ 订单总金额 / 状态 / 创建时间。
     */
    public String renderPicklistHtml(String orderId) {
        Order o = load(orderId);
        StringBuilder sb = new StringBuilder(512 + o.items().size() * 80);
        sb.append("<!DOCTYPE html><html lang=\"zh\"><head><meta charset=\"UTF-8\">")
          .append("<title>拣货单 - ").append(htmlEscape(o.id())).append("</title>")
          .append("<style>")
          .append("body{font-family:system-ui,sans-serif;padding:24px;color:#1a1a1a;}")
          .append("h1{font-size:24px;margin:0 0 16px;}")
          .append("table{width:100%;border-collapse:collapse;margin:16px 0;}")
          .append("th,td{border:1px solid #ccc;padding:8px 12px;text-align:left;}")
          .append("th{background:#f4f4f4;}")
          .append(".right{text-align:right;}")
          .append(".meta{color:#666;font-size:14px;margin-bottom:8px;}")
          .append("@media print{body{padding:0;}.no-print{display:none;}}")
          .append("</style></head><body>")
          .append("<h1>拣货单</h1>")
          .append("<div class=\"meta\">订单号:").append(htmlEscape(o.id())).append("</div>")
          .append("<div class=\"meta\">用户 ID:").append(htmlEscape(o.userId())).append("</div>")
          .append("<div class=\"meta\">状态:").append(o.status().code()).append("</div>")
          .append("<div class=\"meta\">创建时间:").append(o.createdAt()).append("</div>")
          .append("<div class=\"meta\">配送方式：").append(switch (String.valueOf(o.shippingMethod())) {
              case "SF" -> "顺丰速运";
              case "ZTO" -> "中通快递";
              case "FREE" -> "免运费";
              default -> "未记录";
          }).append("</div>");
        ShippingAddress address = o.shippingAddress();
        if (address != null) {
            sb.append("<p>收货人：").append(htmlEscape(address.name())).append("　")
              .append(htmlEscape(address.phone())).append("</p><p>收货地址：")
              .append(htmlEscape(address.province())).append(htmlEscape(address.city()))
              .append(htmlEscape(address.district())).append(htmlEscape(address.detail())).append("</p>");
        } else {
            sb.append("<p>此订单未记录收货地址，请先与买家核实。</p>");
        }
        if (o.remark() != null) sb.append("<p>订单备注：").append(htmlEscape(o.remark())).append("</p>");
        sb.append("<table><thead><tr><th>#</th><th>商品</th><th class=\"right\">单价</th>")
          .append("<th class=\"right\">数量</th><th class=\"right\">小计</th></tr></thead><tbody>");
        int i = 1;
        for (var it : o.items()) {
            sb.append("<tr>")
              .append("<td>").append(i++).append("</td>")
              .append("<td>").append(htmlEscape(it.productName())).append("</td>")
              .append("<td class=\"right\">¥ ").append(it.unitPrice().toPlainString()).append("</td>")
              .append("<td class=\"right\">").append(it.quantity()).append("</td>")
              .append("<td class=\"right\">¥ ").append(it.subtotal().toPlainString()).append("</td>")
              .append("</tr>");
        }
        sb.append("</tbody><tfoot>");
        if (o.subtotal().signum() > 0) {
            sb.append("<tr><td colspan=\"5\" class=\"right\">商品 ¥ ").append(o.subtotal().toPlainString())
              .append("　运费 ¥ ").append(o.shippingFee().toPlainString())
              .append("　优惠 ¥ ").append(o.discount().toPlainString()).append("</td></tr>");
        }
        sb.append("<tr><th colspan=\"4\" class=\"right\">合计</th>")
          .append("<th class=\"right\">¥ ").append(o.totalAmount().toPlainString()).append("</th></tr></tfoot>")
          .append("</table>")
          .append("<p class=\"no-print\">使用浏览器打印功能（Ctrl+P 或 ⌘+P）打印或另存为 PDF。</p>")
          .append("</body></html>");
        return sb.toString();
    }

    /** HTML 字段转义:含 {@code <} / {@code >} / {@code &} / {@code "} / {@code '} 时转义。 */
    private static String htmlEscape(String value) {
        if (value == null) return "";
        return value.replace("&", "&amp;")
                    .replace("<", "&lt;")
                    .replace(">", "&gt;")
                    .replace("\"", "&quot;")
                    .replace("'", "&#39;");
    }

    // ----- helpers -----

    private Order load(String orderId) {
        return orders.findById(orderId)
                .map(OrderMapper::toDomain)
                .orElseThrow(() -> new NotFoundException("订单不存在:" + orderId));
    }

    private void restoreStock(List<OrderItem> items) {
        for (OrderItem item : items) {
            if (products.restoreStock(item.productId(), item.quantity()) == 0) {
                if (transactions.enabled()) throw new DomainException("商品记录不存在，无法恢复库存，请联系商家");
                meterRegistry.counter("orders.stock.restore.missing").increment();
            }
        }
    }

    private OrderResponse persistStatus(Order previous, Order next) {
        if (orders.updateStatusIfCurrent(previous.id(), previous.status().code(), next.status().code(),
                next.cancelReason(), next.updatedAt()) != 1) {
            throw new DomainException("订单状态已变更，请刷新后再试");
        }
        return OrderResponse.from(next);
    }

    private static Role currentRole() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            return null;
        }
        return auth.getAuthorities().stream()
                .map(a -> a.getAuthority())
                .filter(s -> s.startsWith("ROLE_"))
                .map(s -> s.substring(5))
                .map(Role::valueOf)
                .findFirst()
                .orElse(null);
    }

    private static String currentUserId() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) return null;
        Object principal = auth.getPrincipal();
        if (principal instanceof com.seafood.shared.security.UserPrincipal up) {
            return up.getId();
        }
        return auth.getName();
    }
}
