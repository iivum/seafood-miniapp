package com.seafood.order.infra;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.Update;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * refunds collection 仓储(参见 design.md §6.1 + specs/admin-batch-operations)。
 *
 * <p>当前(Sprint 3 4.6 引入)只暴露基础 CRUD + 状态过滤查询;后续 4.7 引入 createRefund
 * 业务方法时,OrderService 跨模块调 {@code refunds.save(...)}(经 ApplicationService 边界,
 * 符合 design §1.3「跨模块只走 ApplicationService」约束)。
 */
public interface RefundRepository extends MongoRepository<RefundDocument, String> {

    Optional<RefundDocument> findFirstByOrderIdOrderByCreatedAtDescIdDesc(String orderId);

    /** 同一订单可能有多次被拒绝的历史申请。 */
    boolean existsByOrderIdAndStatus(String orderId, String status);

    long deleteByIdAndStatus(String id, String status);

    @Query("{ '_id': ?0, 'status': ?1 }")
    @Update("{ '$set': { 'status': ?2, 'rejectReason': ?3, 'updatedAt': ?4 } }")
    long updateStatusIfCurrent(String id, String expectedStatus, String status, String rejectReason, Instant updatedAt);

    Page<RefundDocument> findByOrderId(String orderId, Pageable pageable);
    Page<RefundDocument> findByOrderIdAndStatus(String orderId, String status, Pageable pageable);

    /** 按订单 ID 列表批量查(预留 ad-06 订单详情「相关退款」tab)。 */
    List<RefundDocument> findByOrderIdIn(List<String> orderIds);

    /** admin 端按状态分页(REQUESTED 待审核 / APPROVED 已通过 / REJECTED 已拒绝)。 */
    Page<RefundDocument> findByStatus(String status, Pageable pageable);
}
