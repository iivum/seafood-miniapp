package com.seafood.order.domain;

/** 下单时的收货信息，不随地址簿的编辑、删除或默认地址变化而改变。 */
public record ShippingAddress(
        String id, String name, String phone,
        String province, String city, String district, String detail
) {}
