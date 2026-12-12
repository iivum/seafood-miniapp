package com.seafood.product.infra;

/** 单文档版本检查，防止旧表单覆盖下单后的库存。 */
public interface ProductEdits {
    ProductDocument replaceIfUnchanged(ProductDocument previous, ProductDocument next);

    void deleteIfUnused(ProductDocument previous);
}
