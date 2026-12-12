package com.seafood.product.infra;

import com.seafood.shared.error.DomainException;
import org.springframework.data.mongodb.core.FindAndReplaceOptions;
import org.springframework.data.mongodb.core.MongoOperations;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;

public class ProductEditsImpl implements ProductEdits {
    private final MongoOperations mongo;

    public ProductEditsImpl(MongoOperations mongo) {
        this.mongo = mongo;
    }

    @Override
    public ProductDocument replaceIfUnchanged(ProductDocument previous, ProductDocument next) {
        Query expected = unchanged(previous);
        // findAndReplace 沿用原 _id，禁止把删除的商品重新插入。
        next.setId(null);
        ProductDocument saved = mongo.findAndReplace(expected, next, FindAndReplaceOptions.options().returnNew());
        if (saved == null) throw new DomainException("商品或库存已变更，请刷新后重新编辑");
        return saved;
    }

    @Override
    public void deleteIfUnused(ProductDocument previous) {
        String id = previous.getId();
        // 取消订单或未发货退款仍需回补库存。历史已完成订单保留自己的商品快照。
        if (mongo.exists(Query.query(Criteria.where("items.productId").is(id)
                .and("status").in("PENDING", "PAID", "REFUNDING")), "orders")) {
            throw new DomainException("商品仍有关联的待付款、待发货或退款中订单，请先下架商品");
        }
        if (mongo.exists(Query.query(Criteria.where("targetProductId").is(id)), "banners")) {
            throw new DomainException("轮播图仍关联该商品，请先解除关联");
        }
        if (mongo.remove(unchanged(previous), ProductDocument.class).getDeletedCount() != 1) {
            throw new DomainException("商品或库存已变更，请刷新后重试");
        }
    }

    private Query unchanged(ProductDocument previous) {
        return Query.query(Criteria.where("_id").is(previous.getId())
                .and("updatedAt").is(previous.getUpdatedAt())
                .and("stock").is(previous.getStock())
                .and("status").is(previous.getStatus()));
    }
}
