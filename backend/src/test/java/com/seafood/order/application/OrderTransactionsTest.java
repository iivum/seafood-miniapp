package com.seafood.order.application;

import com.mongodb.client.MongoDatabase;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.MongoDatabaseFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OrderTransactionsTest {
    @Test
    void explicitlyEnabledTransactionsNeverSilentlyFallBackOnStandaloneMongo() {
        var factory = mock(MongoDatabaseFactory.class);
        var database = mock(MongoDatabase.class);
        when(factory.getMongoDatabase()).thenReturn(database);
        when(database.runCommand(new Document("hello", 1))).thenReturn(new Document("ok", 1));
        assertThatThrownBy(() -> new OrderTransactions(factory, true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SEAFOOD_ORDERS_TRANSACTIONS");
    }

    @Test
    void legacyModeDoesNotAttemptToStartASession() {
        var factory = mock(MongoDatabaseFactory.class);
        var transactions = new OrderTransactions(factory, false);
        assertThat(transactions.execute(() -> "created")).isEqualTo("created");
        verifyNoInteractions(factory);
    }
}
