package com.seafood.order.api;

import com.seafood.order.api.dto.CartItemRequest;
import com.seafood.order.api.dto.CreateOrderRequest;
import com.seafood.order.application.CartService;
import com.seafood.order.application.OrderService;
import com.seafood.shared.error.DomainException;
import com.seafood.order.infra.OrderRepository;
import com.seafood.order.infra.RefundRepository;
import com.seafood.product.domain.ProductStatus;
import com.seafood.product.infra.ProductDocument;
import com.seafood.product.infra.ProductRepository;
import com.seafood.shared.security.Role;
import com.seafood.shared.security.UserPrincipal;
import com.seafood.user.domain.Address;
import com.seafood.user.infra.UserDocument;
import com.seafood.user.infra.UserRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.bson.Document;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.testcontainers.containers.MongoDBContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.AdditionalAnswers.delegatesTo;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

@Tag("docker")
@Testcontainers
@SpringBootTest(properties = {
        "security.jwt.secret=test-jwt-secret-at-least-32-bytes-long-AAAA",
        "security.jwt.admin-secret=test-jwt-admin-secret-at-least-32-bytes-BBBB",
        "admin.bootstrap.password=test-admin-bootstrap-password-not-default",
        "seafood.orders.transactions=true",
        "wechat.enabled=false"
})
@AutoConfigureMockMvc(addFilters = false)
class CheckoutIT {
    @Container
    static final MongoDBContainer MONGO = new MongoDBContainer("mongo:7");

    @DynamicPropertySource
    static void mongoProps(DynamicPropertyRegistry registry) {
        registry.add("spring.data.mongodb.uri", MONGO::getReplicaSetUrl);
        registry.add("spring.mongodb.uri", MONGO::getReplicaSetUrl);
    }

    @Autowired MockMvcTester mvc;
    @Autowired UserRepository users;
    @Autowired ProductRepository products;
    @Autowired OrderRepository orders;
    @Autowired CartService carts;
    @Autowired OrderService orderService;
    @Autowired RefundRepository refunds;
    @Autowired MongoTemplate mongo;

    private static void login(String id) {
        var me = new UserPrincipal(id, "admin".equals(id) ? Role.ADMIN : Role.CUSTOMER);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(me, null, me.getAuthorities()));
    }

    @BeforeEach
    void prepare() {
        login("buyer");
        orders.deleteAll();
        refunds.deleteAll();
        carts.clear("buyer");
        UserDocument user = new UserDocument();
        user.setId("buyer");
        user.setOpenId("checkout-buyer");
        user.setRole("CUSTOMER");
        user.setCreatedAt(Instant.now());
        user.setAddresses(List.of(new Address("addr", "小林", "13800000001",
                "福建省", "厦门市", "思明区", "海滨路1号", true)));
        users.save(user);
        ProductDocument product = new ProductDocument();
        product.setId("fish");
        product.setName("黄花鱼");
        product.setPrice(new BigDecimal("50"));
        product.setStock(10);
        product.setCategory("鱼类");
        product.setStatus(ProductStatus.ACTIVE);
        product.setOnSale(true);
        product.setCreatedAt(Instant.now());
        product.setUpdatedAt(Instant.now());
        products.save(product);
        carts.addItem("buyer", new CartItemRequest("fish", 2));
        carts.addItem("buyer", new CartItemRequest("other", 1));
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void phoneBindingAcceptsWeixinPostAndLegacyPatchForTheCurrentUser() {
        String path = "/api/users/me/phone";
        mvc.post().uri(path).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"  \"}").exchange().assertThat().hasStatus(400);
        String request = "{\"code\":\"dev-checkout\",\"userId\":\"other\"}";
        mvc.post().uri(path).contentType(MediaType.APPLICATION_JSON)
                .content(request).exchange().assertThat().hasStatusOk();
        String phone = users.findById("buyer").orElseThrow().getPhone();
        assertThat(phone).matches("138[0-9]{8}");
        mvc.patch().uri(path).contentType(MediaType.APPLICATION_JSON)
                .content(request).exchange().assertThat().hasStatusOk();
        assertThat(users.findById("buyer").orElseThrow().getPhone()).isEqualTo(phone);
    }

    @Test
    void checkoutThenPayAndReadAfterAddressDeleted() {
        var created = mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","remark":"  到门口打电话  ","shippingMethod":"SF","fromCart":true,
                     "shippingAddress":{"name":"覆盖"},"items":[{"productId":"fish","quantity":2}]}
                    """).exchange();
        created.assertThat().hasStatus(201);
        var order = orders.findAll().getFirst();
        assertThat(order.getShippingAddress().name()).isEqualTo("小林");
        assertThat(order.getRemark()).isEqualTo("到门口打电话");
        assertThat(order.getTotalAmount()).isEqualByComparingTo("102");
        assertThat(carts.get("buyer").items()).extracting("productId").containsExactly("other");
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(8);

        var user = users.findById("buyer").orElseThrow();
        user.setAddresses(List.of());
        users.save(user);
        String path = "/api/orders/" + order.getId();
        mvc.post().uri(path + "/pay").exchange().assertThat().hasStatusOk();
        mvc.get().uri(path).exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.status", v -> v.assertThat().isEqualTo("PAID"))
                .hasPathSatisfying("$.remark", v -> v.assertThat().isEqualTo("到门口打电话"))
                .hasPathSatisfying("$.shippingMethod", v -> v.assertThat().isEqualTo("SF"))
                .hasPathSatisfying("$.shippingAddress.detail", v -> v.assertThat().isEqualTo("海滨路1号"));
        mvc.post().uri(path + "/cancel").exchange().assertThat().hasStatus(409);
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(8);
        assertThat(orders.findById(order.getId()).orElseThrow().getStatus()).isEqualTo("PAID");
        login("other");
        mvc.get().uri(path).exchange().assertThat().hasStatus(404);
        mvc.post().uri(path + "/cancel").exchange().assertThat().hasStatus(404);
    }

    @Test
    void originalMiniProgramCanStillSubmitAddressAndShippingWithoutFromCart() {
        carts.removeItem("buyer", "other");
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","remark":"原版","shippingMethod":"ZTO"}
                    """).exchange().assertThat().hasStatus(201).bodyJson()
                .hasPathSatisfying("$.shippingAddress.name", v -> v.assertThat().isEqualTo("小林"))
                .hasPathSatisfying("$.remark", v -> v.assertThat().isEqualTo("原版"))
                .hasPathSatisfying("$.shippingMethod", v -> v.assertThat().isEqualTo("ZTO"));
        assertThat(carts.get("buyer").items()).isEmpty();
    }

    @Test
    void adminExportsOnlyMatchingRowsAndNoCustomerDetails() {
        String id = paidOrder();
        login("admin");
        String export = "/api/admin/orders/export?orderId=" + id;
        mvc.get().uri(export + "&status=PAID").exchange().assertThat().hasStatusOk().bodyText()
                .contains(id).doesNotContain("请轻放", "13800000001", "海滨路1号");
        mvc.get().uri(export + "&status=PENDING").exchange().assertThat().hasStatusOk().bodyText()
                .doesNotContain(id);
        var fish = products.findById("fish").orElseThrow();
        fish.setName(" =1+2");
        products.save(fish);
        mvc.get().uri("/api/admin/products/export?category=鱼类&status=ACTIVE")
                .exchange().assertThat().hasStatusOk().bodyText().contains("fish,' =1+2,鱼类");
        mvc.get().uri("/api/admin/products/export?category=鱼类&status=DISCONTINUED")
                .exchange().assertThat().hasStatusOk().bodyText().doesNotContain("fish,");
    }

    @Test
    void competingCartCheckoutsCanCommitOnlyOnce() throws Exception {
        var start = new CyclicBarrier(2);
        var request = new CreateOrderRequest(List.of(new CartItemRequest("fish", 2)), "SF", "addr", "并发", true);
        Callable<Boolean> submit = () -> {
            login("buyer");
            try {
                start.await(10, TimeUnit.SECONDS);
                orderService.checkout(new UserPrincipal("buyer", Role.CUSTOMER), request);
                return true;
            } catch (DomainException conflict) {
                assertThat(conflict.getMessage()).contains("变更");
                return false;
            } finally {
                SecurityContextHolder.clearContext();
            }
        };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(submit);
            var second = executor.submit(submit);
            assertThat(List.of(first.get(20, TimeUnit.SECONDS), second.get(20, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(true, false);
        }
        assertThat(orders.count()).isEqualTo(1);
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(8);
        assertThat(carts.get("buyer").items()).extracting("productId").containsExactly("other");
    }

    @Test
    void linkedProductsMustBeRetainedForRestockAndBannerNavigation() {
        String path = "/api/admin/products/fish";
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","fromCart":true,"items":[{"productId":"fish","quantity":2}]}
                    """).exchange().assertThat().hasStatus(201);
        login("admin");
        mvc.delete().uri(path).exchange().assertThat().hasStatus(409);
        mvc.post().uri("/api/admin/orders/" + orders.findAll().getFirst().getId() + "/cancel")
                .exchange().assertThat().hasStatusOk();
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
        var banner = new Document("_id", "linked").append("targetProductId", "fish");
        mongo.insert(banner, "banners");
        try {
            mvc.delete().uri(path).exchange().assertThat().hasStatus(409);
        } finally {
            mongo.getCollection("banners").deleteOne(new Document("_id", "linked"));
        }
        mvc.delete().uri(path).exchange().assertThat().hasStatus(204);
        assertThat(products.existsById("fish")).isFalse();
    }

    @Test
    void directBuyPreservesCartAndIgnoresBlankRemark() {
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","remark":"   ","items":[{"productId":"fish","quantity":1}]}
                    """).exchange().assertThat().hasStatus(201);
        assertThat(carts.get("buyer").items()).hasSize(2);
        var order = orders.findAll().getFirst();
        assertThat(order.getShippingAddress().phone()).isEqualTo("13800000001");
        assertThat(order.getRemark()).isNull();
    }

    @Test
    void badAddressStaleCartOrLongNoteCannotConsumeStock() {
        String json = """
                {"fromCart":true,"addressId":"%s","remark":"%s","items":[{"productId":"fish","quantity":%d}]}
                """;
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content(json.formatted("deleted", "", 2)).exchange().assertThat().hasStatus(409);
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content(json.formatted("addr", "", 3)).exchange().assertThat().hasStatus(409);
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content(json.formatted("addr", "鱼".repeat(51), 2)).exchange().assertThat().hasStatus(400);
        assertThat(orders.count()).isZero();
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
        assertThat(carts.get("buyer").items()).hasSize(2);
    }

    @Test
    void cancelRestoresSoldOutStockExactlyOnce() {
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","fromCart":false,"items":[{"productId":"fish","quantity":10}]}
                    """).exchange().assertThat().hasStatus(201);
        var product = products.findById("fish").orElseThrow();
        assertThat(product.getStock()).isZero();
        assertThat(carts.get("buyer").items().stream().filter(it -> it.productId().equals("fish"))
                .findFirst().orElseThrow().available()).isFalse();
        assertThat(product.getStatus()).isEqualTo(ProductStatus.OUT_OF_STOCK);
        String path = "/api/orders/" + orders.findAll().getFirst().getId();
        mvc.post().uri(path + "/cancel?reason=user").exchange().assertThat().hasStatusOk();
        mvc.post().uri(path + "/cancel").exchange().assertThat().hasStatus(409);
        mvc.post().uri(path + "/pay").exchange().assertThat().hasStatus(409);
        var restored = products.findById("fish").orElseThrow();
        assertThat(restored.getStock()).isEqualTo(10);
        assertThat(restored.getStatus()).isEqualTo(ProductStatus.ACTIVE);
        assertThat(orders.findAll().getFirst().getShippingAddress().name()).isEqualTo("小林");
    }

    @Test
    void explicitModeNeverFallsBackToWholeCart() {
        for (String body : List.of(
                "{\"fromCart\":false,\"addressId\":\"addr\",\"items\":[]}",
                "{\"fromCart\":true,\"addressId\":\"addr\"}",
                "{\"fromCart\":false,\"items\":[{\"productId\":\"fish\",\"quantity\":1}]}")) {
            mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                    .content(body).exchange().assertThat().hasStatus(409);
        }
        assertThat(orders.count()).isZero();
        assertThat(carts.get("buyer").items()).hasSize(2);
    }

    @Test
    void failureCleaningCartRollsBackOrderAndStock() {
        // 仅在本测试的容器里让最后一次写操作失败，验证前三次写入共享事务。
        mongo.executeCommand(new Document("collMod", "carts")
                .append("validator", Document.parse("{'items.1':{'$exists':true}}")));
        try {
            var result = mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                    .content("""
                        {"addressId":"addr","fromCart":true,"items":[{"productId":"fish","quantity":2}]}
                        """).exchange();
            assertThat(result.getResponse().getStatus()).isGreaterThanOrEqualTo(400);
            assertThat(orders.count()).isZero();
            assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
            assertThat(carts.get("buyer").items()).hasSize(2);
        } finally {
            mongo.executeCommand(new Document("collMod", "carts").append("validator", new Document()));
        }
    }

    @Test
    void failedRestockDoesNotLeaveACancelledOrder() {
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","fromCart":false,"items":[{"productId":"fish","quantity":2}]}
                    """).exchange().assertThat().hasStatus(201);
        var order = orders.findAll().getFirst();
        products.deleteById("fish");
        mvc.post().uri("/api/orders/" + order.getId() + "/cancel").exchange().assertThat().hasStatus(409);
        assertThat(orders.findById(order.getId()).orElseThrow().getStatus()).isEqualTo("PENDING");
    }

    private String paidOrder() {
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","remark":"<请轻放>&","shippingMethod":"SF","fromCart":true,
                     "items":[{"productId":"fish","quantity":2}]}
                    """).exchange().assertThat().hasStatus(201);
        String id = orders.findAll().getFirst().getId();
        mvc.post().uri("/api/orders/" + id + "/pay").exchange().assertThat().hasStatusOk();
        return id;
    }

    @Test
    void adminCanFindPrintShipAndSupplementOnlyMissingTracking() {
        String id = paidOrder();
        String path = "/api/admin/orders/" + id;
        String reminder = "/api/orders/" + id + "/remind-ship";
        mvc.post().uri(reminder).exchange().assertThat().hasStatus(204);
        var first = orders.findById(id).orElseThrow().getShipReminderAt();
        assertThat(first).isNotNull();
        mvc.post().uri(reminder).exchange().assertThat().hasStatus(204);
        assertThat(orders.findById(id).orElseThrow().getShipReminderAt()).isEqualTo(first);
        login("admin");
        mvc.get().uri("/api/admin/orders?status=SHIPPED&orderId=" + id).exchange().assertThat()
                .hasStatusOk().bodyJson().hasPathSatisfying("$.totalElements", v -> v.assertThat().isEqualTo(0));
        var list = mvc.get().uri("/api/admin/orders?status=PAID&orderId=" + id).exchange();
        list.assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.content[0].shipReminderAt", v -> v.assertThat().isNotNull())
                .hasPathSatisfying("$.content[0].id", v -> v.assertThat().isEqualTo(id));
        list.assertThat().bodyText().doesNotContain("13800000001", "请轻放");
        mvc.get().uri(path + "/detail").exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.order.shippingAddress.name", v -> v.assertThat().isEqualTo("小林"))
                .hasPathSatisfying("$.order.remark", v -> v.assertThat().isEqualTo("<请轻放>&"));
        mvc.get().uri(path + "/print-picklist").exchange().assertThat().hasStatusOk().bodyText()
                .contains("海滨路1号", "&lt;请轻放&gt;&amp;", "102").doesNotContain("<请轻放>");
        mvc.post().uri(path + "/ship").contentType(MediaType.APPLICATION_JSON)
                .content("{\"carrier\":\"顺丰\"}").exchange().assertThat().hasStatus(409);
        mvc.post().uri(path + "/ship").exchange().assertThat().hasStatusOk();
        mvc.post().uri(path + "/ship").exchange().assertThat().hasStatus(409);
        String logistics = """
                {"carrier":"顺丰","trackingNumber":"SF123456"}
                """;
        mvc.post().uri(path + "/tracking").contentType(MediaType.APPLICATION_JSON)
                .content(logistics).exchange().assertThat().hasStatusOk();
        mvc.post().uri(path + "/tracking").contentType(MediaType.APPLICATION_JSON)
                .content(logistics).exchange().assertThat().hasStatus(409);
        login("buyer");
        mvc.get().uri("/api/orders/" + id).exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.tracking.trackingNumber", v -> v.assertThat().isEqualTo("SF123456"));
        mvc.post().uri("/api/orders/" + id + "/confirm-receive").exchange().assertThat().hasStatusOk();
    }

    @Test
    void rejectedRefundRestoresPaidAndResubmissionRestocksExactlyOnce() {
        String id = paidOrder();
        String request = "/api/orders/" + id + "/refund";
        String body = """
                {"reason":"临时出差","amount":102}
                """;
        mvc.post().uri(request).contentType(MediaType.APPLICATION_JSON)
                .content(body).exchange().assertThat().hasStatus(201);
        login("admin");
        String admin = "/api/admin/refunds/" + refunds.findAll().getFirst().getId();
        mvc.post().uri(admin + "/reject").exchange().assertThat().hasStatus(409);
        mvc.post().uri(admin + "/reject?reason=verify").exchange().assertThat().hasStatusOk();
        mvc.get().uri("/api/admin/refunds?orderId=" + id + "&status=REJECTED").exchange().assertThat()
                .hasStatusOk().bodyJson()
                .hasPathSatisfying("$.content[0].reason", v -> v.assertThat().isEqualTo("临时出差"))
                .hasPathSatisfying("$.content[0].rejectReason", v -> v.assertThat().isEqualTo("verify"));
        assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("PAID");
        login("buyer");
        mvc.get().uri("/api/orders/" + id).exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.latestRefund.rejectReason", v -> v.assertThat().isEqualTo("verify"));
        mvc.post().uri(request).contentType(MediaType.APPLICATION_JSON)
                .content(body).exchange().assertThat().hasStatus(201);
        String newId = orders.findById(id).orElseThrow().getRefundId();
        login("admin");
        String approve = "/api/admin/refunds/" + newId + "/approve";
        mvc.post().uri(approve).exchange().assertThat().hasStatusOk();
        mvc.post().uri(approve).exchange().assertThat().hasStatus(409);
        assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("REFUNDED");
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
    }

    // 用同一份 MongoDB 数据和关闭事务的服务模拟单机模式。仅同步最初两次读取，
    // 两个请求看到相同旧状态后再竞争写入。全部更新、查询和库存操作仍走真实数据库。
    private void raceWithoutTransactions(String id, Consumer<OrderService> first,
                                         Consumer<OrderService> second) throws Exception {
        var barrier = new CyclicBarrier(2);
        var reads = new AtomicInteger();
        OrderRepository gated = mock(OrderRepository.class, delegatesTo(orders));
        doAnswer(call -> {
            var snapshot = orders.findById(id);
            if (reads.incrementAndGet() <= 2) barrier.await(10, TimeUnit.SECONDS);
            return snapshot;
        }).when(gated).findById(id);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var a = executor.submit(attempt(gated, first));
            var b = executor.submit(attempt(gated, second));
            assertThat(List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(true, false);
        }
    }

    private Callable<Boolean> attempt(OrderRepository gated, Consumer<OrderService> action) {
        return () -> {
            login("admin");
            try {
                action.accept(new OrderService(gated, null, products, refunds, new SimpleMeterRegistry()));
                return true;
            } catch (DomainException conflict) {
                assertThat(conflict.getMessage()).containsAnyOf("变更", "进行中");
                return false;
            } finally {
                SecurityContextHolder.clearContext();
            }
        };
    }

    @Test
    void standaloneConcurrentApprovalsRestockOnlyOnce() throws Exception {
        String id = paidOrder();
        String refund = orderService.requestRefund(id, new BigDecimal("102"), "出差").id();
        raceWithoutTransactions(id, s -> s.approveRefund(refund), s -> s.approveRefund(refund));
        assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("REFUNDED");
        assertThat(refunds.findById(refund).orElseThrow().getStatus()).isEqualTo("APPROVED");
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
    }

    @Test
    void standaloneApprovalAndRejectionCannotBothSucceed() throws Exception {
        String id = paidOrder();
        String refund = orderService.requestRefund(id, new BigDecimal("102"), "出差").id();
        raceWithoutTransactions(id, s -> s.approveRefund(refund), s -> s.rejectRefund(refund, "请补充凭证"));
        var review = refunds.findById(refund).orElseThrow();
        assertThat(review.getStatus()).isIn("APPROVED", "REJECTED");
        boolean approved = "APPROVED".equals(review.getStatus());
        var order = orders.findById(id).orElseThrow();
        assertThat(order.getStatus()).isEqualTo(approved ? "REFUNDED" : "PAID");
        assertThat(order.getRefundId()).isEqualTo(approved ? refund : null);
        assertThat(review.getRejectReason()).isEqualTo(approved ? null : "请补充凭证");
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(approved ? 10 : 8);
    }

    @Test
    void standaloneShipmentAndRefundCannotOverwriteEachOther() throws Exception {
        String id = paidOrder();
        raceWithoutTransactions(id, s -> s.ship(id, "顺丰", "SF102"),
                s -> s.requestRefund(id, new BigDecimal("102"), "出差"));
        var order = orders.findById(id).orElseThrow();
        if ("SHIPPED".equals(order.getStatus())) {
            assertThat(order.getTracking().trackingNumber()).isEqualTo("SF102");
            assertThat(order.getRefundId()).isNull();
            assertThat(refunds.count()).isZero();
            assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(8);
        } else {
            assertThat(order.getStatus()).isEqualTo("REFUNDING");
            assertThat(order.getTracking()).isNull();
            assertThat(refunds.findById(order.getRefundId()).orElseThrow().getOriginalOrderStatus())
                    .isEqualTo("PAID");
            orderService.approveRefund(order.getRefundId());
            assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
        }
    }

    @Test
    void standaloneParallelRequestsLeaveOneLinkedRefund() throws Exception {
        String id = paidOrder();
        raceWithoutTransactions(id, s -> s.requestRefund(id, BigDecimal.TEN, "少货"),
                s -> s.requestRefund(id, BigDecimal.ONE, "运费"));
        var order = orders.findById(id).orElseThrow();
        assertThat(order.getStatus()).isEqualTo("REFUNDING");
        assertThat(refunds.findAll()).singleElement().satisfies(refund -> {
            assertThat(refund.getId()).isEqualTo(order.getRefundId());
            assertThat(refund.getStatus()).isEqualTo("REQUESTED");
        });
    }

    @Test
    void standaloneConcurrentTrackingKeepsOneNumber() throws Exception {
        String id = paidOrder();
        orderService.ship(id);
        raceWithoutTransactions(id, s -> s.addTracking(id, "顺丰", "SF1"), s -> s.addTracking(id, "顺丰", "SF2"));
        var order = orders.findById(id).orElseThrow();
        assertThat(order.getStatus()).isEqualTo("SHIPPED");
        assertThat(order.getTracking().trackingNumber()).isIn("SF1", "SF2");
    }

    @Test
    void standaloneFailedOrderWriteRevertsOnlyThisRefundAndAllowsRetry() {
        String id = paidOrder();
        var standalone = new OrderService(orders, null, products, refunds, new SimpleMeterRegistry());
        mongo.executeCommand(new Document("collMod", "orders")
                .append("validator", Document.parse("{'status':{'$ne':'REFUNDING'}}")));
        try {
            assertThatThrownBy(() -> standalone.requestRefund(id, new BigDecimal("102"), "出差"))
                    .isInstanceOf(org.springframework.dao.DataAccessException.class);
            assertThat(refunds.count()).isZero();
            assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("PAID");
        } finally {
            mongo.executeCommand(new Document("collMod", "orders").append("validator", new Document()));
        }

        var refund = standalone.requestRefund(id, new BigDecimal("102"), "出差");
        mongo.executeCommand(new Document("collMod", "orders")
                .append("validator", Document.parse("{'status':{'$ne':'REFUNDED'}}")));
        try {
            assertThatThrownBy(() -> standalone.approveRefund(refund.id()))
                    .isInstanceOf(org.springframework.dao.DataAccessException.class);
            assertThat(refunds.findById(refund.id()).orElseThrow().getStatus()).isEqualTo("REQUESTED");
            assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("REFUNDING");
            assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(8);
        } finally {
            mongo.executeCommand(new Document("collMod", "orders").append("validator", new Document()));
        }
        standalone.approveRefund(refund.id());
        assertThat(products.findById("fish").orElseThrow().getStock()).isEqualTo(10);
    }

    @Test
    void failedRefundDoesNotLeaveAnOrphan() {
        String id = paidOrder();
        mongo.executeCommand(new Document("collMod", "orders")
                .append("validator", Document.parse("{'status':{'$ne':'REFUNDING'}}")));
        try {
            var result = mvc.post().uri("/api/orders/" + id + "/refund").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"amount\":102,\"reason\":\"临时出差\"}").exchange();
            assertThat(result.getResponse().getStatus()).isGreaterThanOrEqualTo(400);
            assertThat(refunds.count()).isZero();
            assertThat(orders.findById(id).orElseThrow().getStatus()).isEqualTo("PAID");
        } finally {
            mongo.executeCommand(new Document("collMod", "orders").append("validator", new Document()));
        }
    }

    @Test
    void productEditPreservesGalleryAndCannotUndoAStockReservation() {
        login("admin");
        String path = "/api/admin/products/fish";
        String edit = """
                {"name":"黄花鱼","price":50,"stock":10,"category":"鱼类","status":"ACTIVE",
                 "imageUrls":["/a.jpg","/b.jpg"],"expectedUpdatedAt":"%s",
                 "skus":[{"name":"一斤","price":50,"stock":10},{"name":"两斤","price":97,"stock":3}]}
                """;
        mvc.put().uri(path).contentType(MediaType.APPLICATION_JSON)
                .content(edit.formatted(products.findById("fish").orElseThrow().getUpdatedAt()))
                .exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.imageUrl", v -> v.assertThat().isEqualTo("/a.jpg"))
                .hasPathSatisfying("$.imageUrls[1]", v -> v.assertThat().isEqualTo("/b.jpg"));
        var previous = products.findById("fish").orElseThrow();
        login("buyer");
        String orderId = paidOrder();
        login("admin");
        mvc.put().uri(path).contentType(MediaType.APPLICATION_JSON).content(edit.formatted(previous.getUpdatedAt()))
                .exchange().assertThat().hasStatus(409);
        mvc.get().uri(path).exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.skus[0].stock", v -> v.assertThat().isEqualTo(8))
                .hasPathSatisfying("$.skus[1].stock", v -> v.assertThat().isEqualTo(3));
        assertThat(orders.findById(orderId).orElseThrow().getStatus()).isEqualTo("PAID");
    }

    @Test
    void dashboardStockShortcutAndFilteredListAgreeEvenWhenAZeroStockItemIsDiscontinued() {
        login("admin");
        var product = products.findById("fish").orElseThrow();
        product.setStock(0);
        product.setOnSale(false);
        product.setStatus(ProductStatus.DISCONTINUED);
        products.save(product);
        mvc.get().uri("/api/admin/dashboard").exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.orderStats.gmvToday", value -> value.assertThat().isEqualTo(0))
                .hasPathSatisfying("$.orderStats.avgOrderToday", value -> value.assertThat().isEqualTo(0))
                .hasPathSatisfying("$.productStats.outOfStock", value -> value.assertThat().isEqualTo(0))
                .hasPathSatisfying("$.lowStock", value -> value.assertThat().isEqualTo(List.of()));

        product.setStatus(ProductStatus.OUT_OF_STOCK);
        products.save(product);
        mvc.get().uri("/api/admin/dashboard").exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.productStats.outOfStock", value -> value.assertThat().isEqualTo(1))
                .hasPathSatisfying("$.lowStock[0].id", value -> value.assertThat().isEqualTo("fish"));
        mvc.get().uri("/api/admin/products?status=OUT_OF_STOCK").exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.content[0].id", value -> value.assertThat().isEqualTo("fish"));
    }

    @Test
    void dashboardCountsNewOrdersButSalesAndAverageExcludeUnpaid() {
        paidOrder();
        mvc.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"addressId":"addr","fromCart":false,"items":[{"productId":"fish","quantity":1}]}
                    """).exchange().assertThat().hasStatus(201);
        login("admin");
        mvc.get().uri("/api/admin/dashboard").exchange().assertThat().hasStatusOk().bodyJson()
                .hasPathSatisfying("$.orderStats.today", v -> v.assertThat().isEqualTo(2))
                .hasPathSatisfying("$.orderStats.awaitingShipment", v -> v.assertThat().isEqualTo(1))
                .hasPathSatisfying("$.orderStats.gmvToday", v -> v.assertThat().satisfies(value -> assertThat(new BigDecimal(value.toString())).isEqualByComparingTo("102")))
                .hasPathSatisfying("$.orderStats.avgOrderToday", v -> v.assertThat().satisfies(value -> assertThat(new BigDecimal(value.toString())).isEqualByComparingTo("102")))
                .hasPathSatisfying("$.topProducts[0].totalQuantitySold", v -> v.assertThat().isEqualTo(2));
    }
}
