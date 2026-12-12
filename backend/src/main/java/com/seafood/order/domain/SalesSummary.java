package com.seafood.order.domain;

import java.math.BigDecimal;
import java.util.List;

/** 按下单时间归集，待付款、取消、退款中及已退款订单不计入有效成交。 */
public record SalesSummary(long count, BigDecimal amount) {
    public static final List<String> STATUSES = List.of("PAID", "SHIPPED", "COMPLETED");
    public static final SalesSummary EMPTY = new SalesSummary(0, BigDecimal.ZERO);
}
