package com.seafood.product.infra;

import com.seafood.product.domain.ProductStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.Update;

import java.util.List;
import java.util.Optional;

public interface ProductRepository extends MongoRepository<ProductDocument, String>, ProductEdits {

    // 订单按默认规格售卖。库存变化时在同一条更新中同步首个 SKU，保留其它规格。
    String SYNC_DEFAULT_SKU = """
            { '$set': { 'skus': { '$cond': [
                { '$gt': [{ '$size': { '$ifNull': ['$skus', []] } }, 0] },
                { '$concatArrays': [
                    [{ '$mergeObjects': [{ '$arrayElemAt': ['$skus', 0] }, { 'stock': '$stock' }] }],
                    { '$slice': ['$skus', 1, 50] }
                ] },
                '$skus'
            ] } } }
            """;

    Page<ProductDocument> findByStatus(ProductStatus status, Pageable pageable);

    Page<ProductDocument> findByCategory(String category, Pageable pageable);

    /**
     * fix-category-bad-status-500:公共分类浏览专用——查询级过滤 status，与
     * {@link #findByStatus} 的无分类分支语义对齐。区别于 {@link #findByCategory}
     * （无状态过滤，管理后台需要看到所有状态，含 admin 专用），这条方法只给
     * {@code ProductService.listPublic} 用，天然排除非 ACTIVE（含非法 status
     * 值）文档，不会触发 document→entity 转换阶段的枚举反序列化崩溃。
     */
    Page<ProductDocument> findByCategoryAndStatus(String category, ProductStatus status, Pageable pageable);

    long countByStatus(ProductStatus status);

    Optional<ProductDocument> findFirstByName(String name);

    // 已下架商品不进入补货队列，按库存和主键稳定排序。
    List<ProductDocument> findTop10ByStatusInAndStockLessThanOrderByStockAscIdAsc(
            List<ProductStatus> statuses, int threshold);

    // 条件扣减避免并发下单覆盖彼此的库存，并同步更新售罄状态。
    @Query("{ '_id': ?0, 'status': 'ACTIVE', 'stock': { '$gte': ?1 } }")
    @Update(pipeline = {"""
            { '$set': {
              'stock': { '$subtract': ['$stock', ?1] },
              'status': { '$cond': [{ '$eq': ['$stock', ?1] }, 'OUT_OF_STOCK', 'ACTIVE'] },
              'onSale': { '$gt': ['$stock', ?1] },
              'updatedAt': '$$NOW'
            } }
            """, SYNC_DEFAULT_SKU})
    long reserveStock(String productId, int quantity);

    // 只恢复因售罄而停售的商品，保留商家手动下架状态。
    @Query("{ '_id': ?0 }")
    @Update(pipeline = {"""
            { '$set': {
              'stock': { '$add': ['$stock', ?1] },
              'status': { '$cond': [{ '$eq': ['$status', 'OUT_OF_STOCK'] }, 'ACTIVE', '$status'] },
              'onSale': { '$in': ['$status', ['ACTIVE', 'OUT_OF_STOCK']] },
              'updatedAt': '$$NOW'
            } }
            """, SYNC_DEFAULT_SKU})
    long restoreStock(String productId, int quantity);
}
