package com.seafood.order.api.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/** 只接收用户自己的地址 ID。fromCart 标识显式勾选结算，立即购买不改购物车。 */
public record CreateOrderRequest(
        @Valid List<@NotNull CartItemRequest> items,
        String shippingMethod,
        String addressId,
        @Size(max = 50, message = "订单备注最多50个字符") String remark,
        Boolean fromCart
) {}
