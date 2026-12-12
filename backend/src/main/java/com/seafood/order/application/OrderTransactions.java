package com.seafood.order.application;

import com.mongodb.MongoException;
import com.mongodb.ReadConcern;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.seafood.shared.error.DomainException;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.mongodb.MongoDatabaseFactory;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.function.Supplier;

/**
 * 订单写操作的事务边界。单机开发环境可关闭，显式开启时禁止静默降级。
 * 使用程序式事务，使同类内部调用和批量发货的单笔操作也有清晰的提交边界。
 */
@Component
public class OrderTransactions {
    private final TransactionOperations operations;
    private final boolean enabled;

    @Autowired
    public OrderTransactions(MongoDatabaseFactory factory,
                             @Value("${seafood.orders.transactions:false}") boolean enabled) {
        this.enabled = enabled;
        if (!enabled) {
            this.operations = TransactionOperations.withoutTransaction();
            return;
        }
        Document hello = factory.getMongoDatabase().runCommand(new Document("hello", 1));
        if (!hello.containsKey("setName") && !"isdbgrid".equals(hello.get("msg"))) {
            throw new IllegalStateException(
                    "SEAFOOD_ORDERS_TRANSACTIONS=true 需要 MongoDB 副本集或分片集群，请检查连接地址");
        }
        var options = TransactionOptions.builder()
                .readConcern(ReadConcern.SNAPSHOT)
                .writeConcern(WriteConcern.MAJORITY)
                .build();
        this.operations = new TransactionTemplate(new MongoTransactionManager(factory, options));
    }

    boolean enabled() {
        return enabled;
    }

    <T> T execute(Supplier<T> action) {
        try {
            return operations.execute(status -> action.get());
        } catch (RuntimeException failure) {
            // 并发写冲突已中止，请调用方刷新。提交结果不确定时不自动重新建单。
            for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
                if (cause instanceof MongoException mongo &&
                        mongo.hasErrorLabel(MongoException.TRANSIENT_TRANSACTION_ERROR_LABEL)) {
                    throw new DomainException("数据已变更，请刷新后重试");
                }
            }
            throw failure;
        }
    }

    void afterCommit(Runnable callback) {
        if (!enabled || !TransactionSynchronizationManager.isSynchronizationActive()) {
            callback.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() { callback.run(); }
        });
    }
}
