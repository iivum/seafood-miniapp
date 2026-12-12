package com.seafood.order.domain;

import com.seafood.shared.error.DomainException;

/**
 * 订单状态机(参见 design.md §6.3,specs/backend-api §Order lifecycle)。
 *
 * 下单后依次进入待支付、已支付、已发货、已完成。仅待支付可取消。
 * 已支付、已发货、已完成均可申请退款，审核通过进入已退款，拒绝时恢复原状态。
 */
public sealed interface OrderStatus
        permits OrderStatus.Pending, OrderStatus.Paid, OrderStatus.Shipped,
                OrderStatus.Completed, OrderStatus.Cancelled,
                OrderStatus.Refunding, OrderStatus.Refunded {

    String code();

    record Pending()   implements OrderStatus { public String code() { return "PENDING"; } }
    record Paid()      implements OrderStatus { public String code() { return "PAID"; } }
    record Shipped()   implements OrderStatus { public String code() { return "SHIPPED"; } }
    record Completed() implements OrderStatus { public String code() { return "COMPLETED"; } }
    record Cancelled() implements OrderStatus { public String code() { return "CANCELLED"; } }
    /**
     * 退款中(2.6 引入)。订单已 COMPLETED,等待 admin 审核退款申请 → {@link Refunded}。
     * 申请入口:4.7(mp 端)将 {@code COMPLETED} 转 {@code REFUNDING};
     * 拒绝回退:4.8 admin 拒绝时 {@code REFUNDING → COMPLETED}。
     */
    record Refunding() implements OrderStatus { public String code() { return "REFUNDING"; } }
    /**
     * 已退款(4.7 引入,终态)。admin 同意退款后落到此状态 — 不可再流转。
     * 与 {@link Cancelled} 终态并列。
     */
    record Refunded()  implements OrderStatus { public String code() { return "REFUNDED"; } }

    /** 字符串 → 状态(API/DB 反序列化)。 */
    static OrderStatus of(String code) {
        return switch (code) {
            case "PENDING"   -> new Pending();
            case "PAID"      -> new Paid();
            case "SHIPPED"   -> new Shipped();
            case "COMPLETED" -> new Completed();
            case "CANCELLED" -> new Cancelled();
            case "REFUNDING" -> new Refunding();
            case "REFUNDED"  -> new Refunded();
            default -> throw new DomainException("未知订单状态:" + code);
        };
    }

    /** 当前状态是否允许进入 target。集中规则,避免散落判断。 */
    default boolean canTransitionTo(OrderStatus target) {
        return switch (this) {
            case Pending _   -> target instanceof Paid || target instanceof Cancelled;
            case Paid _      -> target instanceof Shipped || target instanceof Refunding;
            case Shipped _   -> target instanceof Completed || target instanceof Refunding;
            // 4.7 补:COMPLETED → REFUNDING(mp 申请退款)
            case Completed _ -> target instanceof Refunding;
            case Cancelled _ -> false;
            // 拒绝时只能恢复至申请时的履约状态，具体目标由退款记录确定。
            case Refunding _ -> target instanceof Refunded || target instanceof Paid
                    || target instanceof Shipped || target instanceof Completed;
            case Refunded _  -> false;
        };
    }
}
