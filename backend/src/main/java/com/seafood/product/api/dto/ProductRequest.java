package com.seafood.product.api.dto;

import com.seafood.product.domain.ProductStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;

public record ProductRequest(
        @NotBlank String name,
        String description,
        @NotNull @Positive BigDecimal price,
        @PositiveOrZero int stock,
        @NotBlank String category,
        String imageUrl,
        ProductStatus status,
        @Size(max = 9) List<@NotBlank String> imageUrls,
        @Size(max = 50) List<@Valid @NotNull SkuInput> skus,
        Instant expectedUpdatedAt
) {
    public ProductRequest(String name, String description, BigDecimal price, int stock,
                          String category, String imageUrl) {
        this(name, description, price, stock, category, imageUrl, null, null, null, null);
    }

    public record SkuInput(
            String id, @NotBlank @Size(max = 100) String name,
            Map<@NotBlank String, @NotNull String> specs,
            @NotNull @Positive BigDecimal price, @NotNull @PositiveOrZero Integer stock,
            @PositiveOrZero @Max(99) Integer sortOrder
    ) {}
}
