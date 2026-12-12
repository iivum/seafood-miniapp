package com.seafood.order.application;

import com.seafood.order.api.dto.CartItemRequest;
import com.seafood.order.api.dto.CreateOrderRequest;
import com.seafood.order.domain.CartItem;
import com.seafood.order.domain.ShippingAddress;
import com.seafood.order.infra.CartDocument;
import com.seafood.order.infra.CartRepository;
import com.seafood.order.infra.OrderDocument;
import com.seafood.order.infra.OrderRepository;
import com.seafood.order.infra.RefundRepository;
import com.seafood.product.domain.ProductStatus;
import com.seafood.product.infra.ProductDocument;
import com.seafood.product.infra.ProductRepository;
import com.seafood.shared.error.DomainException;
import com.seafood.shared.security.Role;
import com.seafood.shared.security.UserPrincipal;
import com.seafood.user.application.UserService;
import com.seafood.user.domain.Address;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataAccessResourceFailureException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 对照 CheckoutIT 的实际落库测试，核对写入前的参数、分支及单机模式失败行为。 */
class OrderCheckoutTest {
    private static final Instant VERSION = Instant.parse("2026-01-01T00:00:00Z");
    private static final CartItemRequest FISH = new CartItemRequest("fish", 2);
    private final UserPrincipal buyer = new UserPrincipal("buyer", Role.CUSTOMER);
    private final OrderRepository orders = mock(OrderRepository.class);
    private final CartRepository carts = mock(CartRepository.class);
    private final ProductRepository products = mock(ProductRepository.class);
    private final UserService users = mock(UserService.class);
    private final SimpleMeterRegistry metrics = new SimpleMeterRegistry();
    private final OrderService service = new OrderService(orders, carts, products,
            mock(RefundRepository.class), metrics, users, new OrderTransactions(null, false));

    @BeforeEach
    void prepareAddress() {
        when(users.getOwnAddress(buyer, "addr")).thenReturn(new Address("addr", "小林", "13800000001",
                "福建省", "厦门市", "思明区", "海滨路1号", false));
    }

    private void stockFish() {
        ProductDocument fish = new ProductDocument();
        fish.setId("fish");
        fish.setName("黄鱼");
        fish.setStock(2);
        fish.setPrice(new BigDecimal("50.00"));
        fish.setStatus(ProductStatus.ACTIVE);
        when(products.findAllById(List.of("fish"))).thenReturn(List.of(fish));
        when(products.reserveStock("fish", 2)).thenReturn(1L);
        when(orders.save(any(OrderDocument.class))).thenAnswer(call -> {
            OrderDocument order = call.getArgument(0);
            order.setId("created");
            return order;
        });
    }

    private void loadBasket(boolean fishSelected) {
        CartDocument cart = new CartDocument();
        cart.setUserId("buyer");
        cart.setUpdatedAt(VERSION);
        cart.setItems(List.of(new CartItem("fish", 2, fishSelected, VERSION),
                new CartItem("shrimp", 1, false, VERSION)));
        when(carts.findById("buyer")).thenReturn(Optional.of(cart));
    }

    @Test
    void explicitSelectionUsesClientSubsetAndServerPriceAndOnlyRemovesPurchasedLine() {
        loadBasket(false);
        stockFish();
        when(carts.removePurchased("buyer", VERSION, List.of("fish"))).thenReturn(1L);
        var order = service.checkout(buyer,
                new CreateOrderRequest(List.of(FISH), "SF", "addr", "  到门请联系  ", true));

        assertThat(order.shippingAddress()).isEqualTo(new ShippingAddress("addr", "小林",
                "13800000001", "福建省", "厦门市", "思明区", "海滨路1号"));
        assertThat(order.remark()).isEqualTo("到门请联系");
        assertThat(order.shippingMethod()).isEqualTo("SF");
        assertThat(order.totalAmount()).isEqualByComparingTo("102");
        assertThat(order.items()).singleElement().satisfies(item -> {
            assertThat(item.productId()).isEqualTo("fish");
            assertThat(item.quantity()).isEqualTo(2);
        });
        verify(products).reserveStock("fish", 2);
        verify(carts).removePurchased("buyer", VERSION, List.of("fish"));
        assertThat(metrics.get("orders.created").tag("paymentMethod", "wechat").counter().count()).isOne();
        assertThat(metrics.find("orders.cart.cleanup.skipped").counter()).isNull();
    }

    @ParameterizedTest
    @NullAndEmptySource
    void implicitCheckoutUsesOnlyServerSelectedLines(List<CartItemRequest> items) {
        loadBasket(true);
        stockFish();
        var order = service.checkout(buyer, new CreateOrderRequest(items, null, "addr", null, null));
        assertThat(order.shippingMethod()).isEqualTo("FREE");
        assertThat(order.totalAmount()).isEqualByComparingTo("90");
        assertThat(order.remark()).isNull();
        verify(carts).removePurchased("buyer", VERSION, List.of("fish"));
    }

    @Test
    void directPurchaseDoesNotReadOrChangeBasket() {
        stockFish();
        var order = service.checkout(buyer, new CreateOrderRequest(List.of(FISH), "ZTO", "addr", "  ", false));
        assertThat(order.totalAmount()).isEqualByComparingTo("98");
        assertThat(order.remark()).isNull();
        verifyNoInteractions(carts);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = "  ")
    void missingAddressIsRejectedBeforeAnyReadOrWrite(String addressId) {
        var request = new CreateOrderRequest(List.of(FISH), "SF", addressId, null, true);
        assertThatThrownBy(() -> service.checkout(buyer, request))
                .isInstanceOf(DomainException.class).hasMessageContaining("请选择收货地址");
        verifyNoInteractions(users, orders, carts, products);
    }

    @Test
    void explicitEmptyOrInvalidSelectionsNeverFallBackToTheWholeCart() {
        loadBasket(false);
        for (var request : List.of(
                new CreateOrderRequest(null, null, "addr", null, false),
                new CreateOrderRequest(List.of(), null, "addr", null, true),
                new CreateOrderRequest(null, null, "addr", null, null),
                new CreateOrderRequest(List.of(FISH, FISH), null, "addr", null, true),
                new CreateOrderRequest(List.of(new CartItemRequest("fish", 1)), null, "addr", null, true),
                new CreateOrderRequest(List.of(FISH), "UNKNOWN", "addr", null, true))) {
            assertThatThrownBy(() -> service.checkout(buyer, request)).isInstanceOf(DomainException.class);
        }
        verifyNoInteractions(orders, products);
    }

    @Test
    void standaloneCleanupFailureDoesNotLoseTheAlreadyCreatedOrder() {
        stockFish();
        loadBasket(true);
        when(carts.removePurchased("buyer", VERSION, List.of("fish")))
                .thenThrow(new DataAccessResourceFailureException("test"));
        var request = new CreateOrderRequest(List.of(FISH), null, "addr", null, true);
        assertThat(service.checkout(buyer, request).id()).isEqualTo("created");
        assertThat(metrics.get("orders.cart.cleanup.failed").counter().count()).isOne();
        verify(orders).save(any(OrderDocument.class));
    }
}
