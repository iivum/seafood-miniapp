package com.seafood.order.infra;

import com.seafood.order.domain.SalesSummary;
import org.springframework.data.mongodb.repository.Aggregation;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.Update;

import java.time.Instant;
import java.util.List;

public interface OrderRepository extends MongoRepository<OrderDocument, String> {

    Page<OrderDocument> findByUserId(String userId, Pageable pageable);

    Page<OrderDocument> findByStatus(String status, Pageable pageable);

    long countByStatus(String status);

    long countByCreatedAtGreaterThanEqual(Instant from);

    // 在数据库中同时计算成交笔数和金额，兼容历史字符串和 Decimal128。
    @Aggregation(pipeline = {
            "{ '$match': { 'createdAt': { '$gte': ?0 }, 'status': { '$in': ?1 } } }",
            "{ '$group': { '_id': null, 'count': { '$sum': 1 }, 'amount': { '$sum': { '$toDecimal': '$totalAmount' } } } }"
    })
    List<SalesSummary> salesSince(Instant from, List<String> statuses);

    List<OrderDocument> findTop500ByOrderByCreatedAtDesc();

    @Query("{ '_id': ?0, 'status': 'PAID', 'shipReminderAt': null }")
    @Update("{ '$set': { 'shipReminderAt': ?1, 'updatedAt': ?1 } }")
    long recordShipReminder(String id, Instant when);

    @Query("{ '_id': ?0, 'status': ?1 }")
    @Update("{ '$set': { 'status': ?2, 'cancelReason': ?3, 'updatedAt': ?4 } }")
    long updateStatusIfCurrent(String id, String expectedStatus, String status, String reason, Instant updatedAt);
}
