package com.seafood.order.infra;

import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.Update;

import java.time.Instant;
import java.util.List;

public interface CartRepository extends MongoRepository<CartDocument, String> {

    // 仅清理本次结算的行。若另一端已更改购物车，保留新版本。
    @Query("{ '_id': ?0, 'updatedAt': ?1 }")
    @Update("{ '$pull': { 'items': { 'productId': { '$in': ?2 } } }, '$currentDate': { 'updatedAt': true } }")
    long removePurchased(String userId, Instant expectedUpdate, List<String> productIds);
}
