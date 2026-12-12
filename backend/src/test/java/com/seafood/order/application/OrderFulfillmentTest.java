package com.seafood.order.application;

import com.seafood.order.domain.OrderItem;
import com.seafood.order.domain.ShippingAddress;
import com.seafood.order.infra.CartRepository;
import com.seafood.order.infra.OrderDocument;
import com.seafood.order.infra.OrderRepository;
import com.seafood.order.infra.RefundDocument;
import com.seafood.order.infra.RefundRepository;
import com.seafood.product.infra.ProductRepository;
import com.seafood.shared.error.DomainException;
import com.seafood.shared.error.NotFoundException;
import com.seafood.shared.security.Role;
import com.seafood.shared.security.UserPrincipal;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OrderFulfillmentTest {
    private static final Instant TIME = Instant.parse("2026-01-01T00:00:00Z");
    private static final PageRequest FIRST = PageRequest.of(0, 20);
    private final OrderRepository orders = mock(OrderRepository.class);
    private final ProductRepository products = mock(ProductRepository.class);
    private final RefundRepository refunds = mock(RefundRepository.class);
    private final OrderService service = new OrderService(orders, mock(CartRepository.class),
            products, refunds, new SimpleMeterRegistry());

    @BeforeEach
    void admin() {
        var user = new UserPrincipal("merchant", Role.ADMIN);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }

    private OrderDocument order(String status) {
        OrderDocument d = new OrderDocument();
        d.setId("o1");
        d.setUserId("buyer");
        d.setStatus(status);
        d.setItems(List.of(new OrderItem("fish", "黄鱼", new BigDecimal("50"), 2)));
        d.setSubtotal(new BigDecimal("100"));
        d.setShippingMethod("SF");
        d.setShippingFee(new BigDecimal("12"));
        d.setDiscount(BigDecimal.TEN);
        d.setTotalAmount(new BigDecimal("102"));
        d.setShippingAddress(new ShippingAddress("addr", "小林", "13800000001",
                "福建省", "厦门市", "思明区", "海滨路1号"));
        d.setRemark("小心<冰袋>");
        d.setCreatedAt(TIME);
        d.setUpdatedAt(TIME);
        return d;
    }

    private RefundDocument refund(String status, String amount) {
        RefundDocument d = new RefundDocument();
        d.setId("r1");
        d.setOrderId("o1");
        d.setUserId("buyer");
        d.setOriginalOrderStatus(status);
        d.setAmount(new BigDecimal(amount));
        d.setStatus("REQUESTED");
        d.setReason("退款申请");
        d.setCreatedAt(TIME);
        d.setUpdatedAt(TIME);
        return d;
    }

    @Test
    void exactOrderSearchAppliesStatusAndPageBeforeShowingASummary() {
        when(orders.findById("o1")).thenReturn(Optional.of(order("PAID")));
        var match = service.listForAdmin("PAID", " o1 ", FIRST);
        assertThat(match.getTotalElements()).isOne();
        assertThat(match.getContent()).singleElement().satisfies(summary -> {
            assertThat(summary.id()).isEqualTo("o1");
            assertThat(summary.shippingAddress()).isNull();
            assertThat(summary.remark()).isNull();
        });
        assertThat(service.listForAdmin("SHIPPED", "o1", FIRST).getTotalElements()).isZero();
        assertThat(service.listForAdmin(null, "o1", FIRST.next()).getContent()).isEmpty();
        assertThat(service.listForAdmin(null, "o1", FIRST).getContent()).hasSize(1);
        assertThat(service.listForAdmin(null, "absent", FIRST).getTotalElements()).isZero();

        String csv = service.exportFilteredOrdersAsCsv("PAID", "o1", 10);
        assertThat(csv).contains("o1,buyer,102,PAID").doesNotContain("海滨路", "13800000001", "冰袋");
        assertThat(service.exportFilteredOrdersAsCsv("PENDING", "o1", 10)).doesNotContain("buyer");
    }

    @Test
    void searchWithBlankParametersDoesNotRequireExactOrderId() {
        var page = new PageImpl<>(List.of(order("PAID")));
        when(orders.findAll(FIRST)).thenReturn(page);
        when(orders.findByStatus("PAID", FIRST)).thenReturn(page);
        assertThat(service.listForAdmin(" ", null, FIRST)).hasSize(1);
        assertThat(service.listForAdmin("PAID", " ", FIRST)).hasSize(1);
        verify(orders).findByStatus("PAID", FIRST);
        verify(orders).findAll(FIRST);
        SecurityContextHolder.clearContext();
        assertThatThrownBy(() -> service.listForAdmin(null, null, FIRST)).isInstanceOf(NotFoundException.class);
    }

    @Test
    void dashboardSeparatesNewOrdersAndAllOutstandingShipments() {
        when(orders.countByCreatedAtGreaterThanEqual(TIME)).thenReturn(6L);
        when(orders.countByStatus("PAID")).thenReturn(13L);
        assertThat(service.countCreatedSince(TIME)).isEqualTo(6);
        assertThat(service.countAwaitingShipment()).isEqualTo(13);
    }

    @Test
    void detailAndPicklistDisplayTheOriginalAddressAndEscapedNote() {
        when(orders.findById("o1")).thenReturn(Optional.of(order("PAID")));
        when(refunds.findFirstByOrderIdOrderByCreatedAtDescIdDesc("o1"))
                .thenReturn(Optional.of(refund("PAID", "102")));
        var detail = service.get("o1");
        assertThat(detail.shippingAddress().name()).isEqualTo("小林");
        assertThat(detail.latestRefund().id()).isEqualTo("r1");
        assertThat(service.renderPicklistHtml("o1"))
                .contains("顺丰速运", "小林", "13800000001", "厦门市思明区海滨路1号",
                        "小心&lt;冰袋&gt;", "运费 ¥ 12", "优惠 ¥ 10")
                .doesNotContain("<冰袋>");
    }

    @Test
    void trackingCanOnlyBeAddedToShippedOrdersWithNoPreviousNumber() {
        when(orders.findById("o1")).thenReturn(Optional.of(order("SHIPPED")));
        when(orders.shipIfUntracked(eq("o1"), eq("SHIPPED"), any(), any(Instant.class))).thenReturn(1L);
        var tracked = service.addTracking("o1", " 顺丰 ", " SF100 ");
        assertThat(tracked.tracking().carrier()).isEqualTo("顺丰");
        assertThat(tracked.tracking().trackingNumber()).isEqualTo("SF100");
        var shipped = order("SHIPPED");
        shipped.setTracking(tracked.tracking());
        when(orders.findById("o1")).thenReturn(Optional.of(shipped));
        assertThatThrownBy(() -> service.addTracking("o1", "顺丰", "SF200")).isInstanceOf(DomainException.class);
        when(orders.findById("o1")).thenReturn(Optional.of(order("PAID")));
        assertThatThrownBy(() -> service.addTracking("o1", "顺丰", "SF200")).isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.addTracking("o1", null, null)).isInstanceOf(DomainException.class)
                .hasMessageContaining("请填写");
        verify(orders).shipIfUntracked(eq("o1"), eq("SHIPPED"), eq(tracked.tracking()), any(Instant.class));
    }

    @Test
    void refundFiltersCanBeCombinedOrUsedIndependently() {
        var result = new PageImpl<>(List.of(refund("PAID", "102")));
        when(refunds.findByOrderIdAndStatus("o1", "REQUESTED", FIRST)).thenReturn(result);
        when(refunds.findByOrderId("o1", FIRST)).thenReturn(result);
        when(refunds.findByStatus("REQUESTED", FIRST)).thenReturn(result);
        assertThat(service.listRefunds("REQUESTED", "o1", FIRST).getContent().getFirst().id()).isEqualTo("r1");
        assertThat(service.listRefunds(" ", "o1", FIRST)).hasSize(1);
        assertThat(service.listRefunds(null, "o1", FIRST)).hasSize(1);
        assertThat(service.listRefunds("REQUESTED", " ", FIRST)).hasSize(1);
        verify(refunds).findByOrderIdAndStatus("o1", "REQUESTED", FIRST);
        verify(refunds).findByStatus("REQUESTED", FIRST);
    }

    @ParameterizedTest
    @CsvSource({"PAID,102.00,true", "PAID,8.50,false", "SHIPPED,102,false", "COMPLETED,102,false"})
    void onlyUnshippedFullRefundAutomaticallyRestocks(String original, String amount, boolean restock) {
        var current = order("REFUNDING");
        current.setRefundId("r1");
        when(orders.findById("o1")).thenReturn(Optional.of(current));
        when(refunds.findById("r1")).thenReturn(Optional.of(refund(original, amount)));
        when(refunds.updateStatusIfCurrent(eq("r1"), eq("REQUESTED"), eq("APPROVED"), isNull(),
                any(Instant.class))).thenReturn(1L);
        when(orders.updateRefundIfCurrent(eq("o1"), eq("REFUNDING"), eq("r1"),
                eq("REFUNDED"), eq("r1"), any(Instant.class))).thenReturn(1L);
        when(products.restoreStock("fish", 2)).thenReturn(1L);
        assertThat(service.approveRefund("r1").status()).isEqualTo("APPROVED");
        if (restock) verify(products).restoreStock("fish", 2);
        else verifyNoInteractions(products);
    }

    @Test
    void staleShipmentAndConfirmationCannotReplaceAnActiveRefund() {
        when(orders.findById("o1")).thenReturn(Optional.of(order("PAID")));
        assertThatThrownBy(() -> service.ship("o1", "顺丰", "SF100"))
                .isInstanceOf(DomainException.class).hasMessageContaining("变更");
        when(orders.findById("o1")).thenReturn(Optional.of(order("SHIPPED")));
        assertThatThrownBy(() -> service.confirmReceive("o1"))
                .isInstanceOf(DomainException.class).hasMessageContaining("变更");
        verify(orders, never()).save(any(OrderDocument.class));
        verifyNoInteractions(products, refunds);
    }

    @Test
    void losingToShipmentRemovesOnlyTheNewUnlinkedRequest() {
        when(orders.findById("o1")).thenReturn(Optional.of(order("PAID")));
        when(refunds.save(any(RefundDocument.class))).thenReturn(refund("PAID", "102"));
        assertThatThrownBy(() -> service.requestRefund("o1", new BigDecimal("102"), "临时出差"))
                .isInstanceOf(DomainException.class).hasMessageContaining("变更");
        verify(refunds).deleteByIdAndStatus("r1", "REQUESTED");
        verifyNoInteractions(products);
    }

    @Test
    void losingAReviewDoesNotWriteTheOrderOrRestock() {
        var current = order("REFUNDING");
        current.setRefundId("r1");
        when(orders.findById("o1")).thenReturn(Optional.of(current));
        when(refunds.findById("r1")).thenReturn(Optional.of(refund("PAID", "102")));
        assertThatThrownBy(() -> service.approveRefund("r1"))
                .isInstanceOf(DomainException.class).hasMessageContaining("退款状态已变更");
        assertThatThrownBy(() -> service.rejectRefund("r1", "少凭证"))
                .isInstanceOf(DomainException.class).hasMessageContaining("退款状态已变更");
        verify(orders, never()).updateRefundIfCurrent(any(), any(), any(), any(), any(), any());
        verifyNoInteractions(products);
    }

    @Test
    void failedOrderTransitionReleasesOnlyThisDecisionAndNeverRestocks() {
        var current = order("REFUNDING");
        current.setRefundId("r1");
        when(orders.findById("o1")).thenReturn(Optional.of(current));
        when(refunds.findById("r1")).thenReturn(Optional.of(refund("PAID", "102")));
        when(refunds.updateStatusIfCurrent(eq("r1"), eq("REQUESTED"), eq("APPROVED"),
                isNull(), any(Instant.class))).thenReturn(1L);
        assertThatThrownBy(() -> service.approveRefund("r1"))
                .isInstanceOf(DomainException.class).hasMessageContaining("订单状态已变更");
        verify(refunds).updateStatusIfCurrent("r1", "APPROVED", "REQUESTED", null, TIME);
        verifyNoInteractions(products);
    }

    @Test
    void staleRefundCannotApproveOrRejectAnotherApplication() {
        var current = order("REFUNDING");
        current.setRefundId("newer");
        when(orders.findById("o1")).thenReturn(Optional.of(current));
        when(refunds.findById("r1")).thenReturn(Optional.of(refund("PAID", "102")));
        assertThatThrownBy(() -> service.approveRefund("r1")).isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.rejectRefund("r1", "凭证缺失")).isInstanceOf(DomainException.class);
        verify(refunds, never()).updateStatusIfCurrent(any(), any(), any(), any(), any());
        verify(orders, never()).updateRefundIfCurrent(any(), any(), any(), any(), any(), any());
        verifyNoInteractions(products);
    }
}
