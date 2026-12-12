package com.seafood.order.api.dto;

import com.seafood.order.domain.Order;
import com.seafood.order.domain.ShippingAddress;
import com.seafood.order.domain.OrderItem;
import com.seafood.order.domain.OrderTracking;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * 订单响应 DTO(参见 specs/backend-api §Order lifecycle)。
 *
 * <p>v2 视觉 / admin-ui 路线图 4.20:本 DTO 暴露 admin-ui OD 期望的 2 个可选字段 —
 * {@code tracking}(4.1 物流,SHIPPED 之后挂值;PENDING / PAID / CANCELLED 为 null)和
 * {@code refundId}(4.7 退款单 id,REFUNDING 状态时挂值,其它状态 null)。前端 OD
 * 详情页 / 时间线 / 退款入口依赖这两个字段。
 *
 * <p>保持 record 不可变 + from() 静态工厂;业务字段均来自 {@link Order} 聚合根,
 * 不暴露 OrderDocument 内部结构。
 */
public record OrderResponse(
        String id,
        String userId,
        List<OrderItem> items,
        BigDecimal subtotal,
        BigDecimal shippingFee,
        BigDecimal discount,
        BigDecimal totalAmount,
        String status,
        String cancelReason,
        OrderTracking tracking,
        String refundId,
        Instant estimatedDelivery,
        Instant createdAt,
        Instant updatedAt,
        ShippingAddress shippingAddress,
        String remark,
        String shippingMethod,
        Instant shipReminderAt,
        RefundResponse latestRefund
) {
    public OrderResponse(String id, String userId, List<OrderItem> items,
                       BigDecimal subtotal, BigDecimal shippingFee, BigDecimal discount,
                       BigDecimal totalAmount, String status, String cancelReason,
                       OrderTracking tracking, String refundId, Instant estimatedDelivery,
                       Instant createdAt, Instant updatedAt) {
        this(id, userId, items, subtotal, shippingFee, discount, totalAmount, status, cancelReason,
                tracking, refundId, estimatedDelivery, createdAt, updatedAt, null, null, null, null, null);
    }

    /** 后台列表和看板只提供概览，收件人及备注限订单详情和拣货单使用。 */
    public OrderResponse summary() {
        return new OrderResponse(id, userId, items, subtotal, shippingFee, discount, totalAmount,
                status, cancelReason, tracking, refundId, estimatedDelivery, createdAt, updatedAt,
                null, null, shippingMethod, shipReminderAt, null);
    }

    public static OrderResponse from(Order o) {
        return from(o, null);
    }

    public static OrderResponse from(Order o, RefundResponse latestRefund) {
        return new OrderResponse(
                o.id(), o.userId(), o.items(),
                o.subtotal(), o.shippingFee(), o.discount(), o.totalAmount(),
                o.status().code(), o.cancelReason(),
                o.tracking(), o.refundId(),
                o.estimatedDelivery(),
                o.createdAt(), o.updatedAt(), o.shippingAddress(), o.remark(), o.shippingMethod(),
                o.shipReminderAt(), latestRefund);
    }
}
