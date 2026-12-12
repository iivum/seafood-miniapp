package com.seafood.order.infra;

import com.seafood.order.domain.Order;
import com.seafood.order.domain.OrderStatus;


public final class OrderMapper {

    private OrderMapper() {}

    public static Order toDomain(OrderDocument d) {
        if (d == null) return null;
        return new Order(
                d.getId(),
                d.getUserId(),
                d.getItems(),
                d.getSubtotal(),
                d.getShippingFee(),
                d.getDiscount(),
                d.getTotalAmount(),
                OrderStatus.of(d.getStatus()),
                d.getCancelReason(),
                d.getTracking(),
                d.getRefundId(),
                d.getEstimatedDelivery(),
                d.getCreatedAt(),
                d.getUpdatedAt(), d.getShippingAddress(), d.getRemark(), d.getShippingMethod(), d.getShipReminderAt());
    }

    public static OrderDocument toDocument(Order o) {
        OrderDocument d = new OrderDocument();
        d.setId(o.id());
        d.setUserId(o.userId());
        d.setItems(o.items());
        d.setSubtotal(o.subtotal());
        d.setShippingFee(o.shippingFee());
        d.setDiscount(o.discount());
        d.setTotalAmount(o.totalAmount());
        d.setStatus(o.status().code());
        d.setCancelReason(o.cancelReason());
        d.setTracking(o.tracking());
        d.setRefundId(o.refundId());
        d.setEstimatedDelivery(o.estimatedDelivery());
        d.setCreatedAt(o.createdAt());
        d.setUpdatedAt(o.updatedAt());
        d.setShippingAddress(o.shippingAddress());
        d.setRemark(o.remark());
        d.setShippingMethod(o.shippingMethod());
        d.setShipReminderAt(o.shipReminderAt());
        return d;
    }
}
