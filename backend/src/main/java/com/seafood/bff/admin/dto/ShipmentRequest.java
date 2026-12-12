package com.seafood.bff.admin.dto;

import jakarta.validation.constraints.Size;

/** 单笔发货或补录物流。承运商与单号需成对填写。 */
public record ShipmentRequest(@Size(max = 50) String carrier, @Size(max = 50) String trackingNumber) {}
