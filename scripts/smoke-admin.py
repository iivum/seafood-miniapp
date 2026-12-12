"""在独立的本机测试库中验证打包后的管理端。用法见 docs/operations/order-transactions.md。

需要 Python Playwright 和 Chromium。会写入测试用户、图片、商品与订单，仅用于可丢弃的环境。
"""
import os
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = f"http://127.0.0.1:{int(os.environ['SEAFOOD_SMOKE_PORT'])}"
RUN = uuid4().hex[:8]
PRODUCT = f"测试黄花鱼-{RUN}"
SHIPPING = "厦门测试路 1 号"
REMARK = "请轻放 <到门口联系>"
SCREENSHOTS = os.environ.get("SEAFOOD_SMOKE_SCREENSHOTS")


def screenshot(page, name):
    if SCREENSHOTS:
        page.screenshot(path=Path(SCREENSHOTS) / (name + ".png"), full_page=True)


def check_mobile_layout(page, name):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
    tables = page.locator("main table")
    assert tables.evaluate_all(
        "(tables) => tables.every(t => t.parentElement.scrollWidth <= t.parentElement.clientWidth + 1)"
    ), name + " 的表格需要横向滚动"
    screenshot(page, "mobile-" + name)


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def link(page, name):
    return page.get_by_role("link", name=name, exact=True)


def login(page):
    page.locator("#username").fill(os.getenv("ADMIN_BOOTSTRAP_USERNAME", "admin"))
    page.locator("#password").fill(os.environ["ADMIN_BOOTSTRAP_PASSWORD"])
    button(page, "登录").click()


def create_product(page):
    link(page, "商品").click()
    button(page, "新增商品").click()
    page.locator("#product-name").fill(PRODUCT)
    page.locator("#product-price").fill("50")
    page.locator("#product-stock").fill("10")
    page.locator("#product-category").click()
    page.get_by_role("option", name="鱼类", exact=True).click()
    gallery = ROOT / "frontend-uni/src/static/images/tabbar"
    page.locator("#product-images").set_input_files([gallery / "home.png", gallery / "cart.png"])
    button(page, "设为主图").click()
    main_image = page.locator('[role="dialog"] img').nth(1).get_attribute("src")
    button(page, "+ 添加 SKU").click()
    page.locator("#sku-name-0").fill("一斤")
    page.locator("#sku-specs-0").fill("净重=500g")
    expect(page.locator("#sku-stock-0")).to_have_value("10")
    screenshot(page, "product")
    with page.expect_response(lambda r: r.url.endswith("/api/admin/products") and r.request.method == "POST") as response:
        button(page, "创建").click()
    assert response.value.status == 201, response.value.text()
    product = response.value.json()
    assert product["imageUrl"] == main_image and len(product["imageUrls"]) == 2
    assert product["skus"][0]["specs"] == {"净重": "500g"}
    assert page.request.get(main_image).ok
    button(page, "编辑 " + PRODUCT).click()
    expect(page.locator("#sku-specs-0")).to_have_value("净重=500g")
    expect(page.locator('[role="dialog"] img')).to_have_count(2)
    page.locator("#product-description").fill("测试商品")
    with page.expect_response(lambda r: r.url.endswith("/api/admin/products/" + product["id"]) and r.request.method == "PUT") as response:
        button(page, "保存").click()
    assert response.value.ok, response.value.text()
    updated = response.value.json()
    assert updated["imageUrls"] == product["imageUrls"] and updated["skus"] == product["skus"]
    expect(page.get_by_role("dialog")).to_have_count(0)
    with page.expect_download() as download:
        link(page, "导出 CSV").click()
    assert PRODUCT in download.value.path().read_text(encoding="utf-8-sig")
    with page.expect_response(lambda r: r.url.endswith("/api/admin/products/" + product["id"] + "/duplicate")) as response:
        button(page, "复制 " + PRODUCT).click()
    copy = response.value.json()
    assert copy["status"] == "OUT_OF_STOCK" and copy["stock"] == 0
    assert copy["skus"][0]["id"] != updated["skus"][0]["id"] and copy["skus"][0]["stock"] == 0
    expect(page.locator("#product-name")).to_have_value(PRODUCT + " (副本)")
    expect(page.locator("#product-status")).to_contain_text("缺货")
    button(page, "取消").click()
    button(page, "删除 " + copy["name"]).click()
    button(page, "确认删除").click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    print("商品创建、多图、规格、编辑、导出、复制及删除通过", flush=True)
    return product["id"]


def banners(page, product_id):
    link(page, "轮播图").click()
    button(page, "新建轮播图").click()
    page.locator("#banner-emoji").fill("🐟")
    page.locator("#banner-title").fill(PRODUCT)
    page.locator("#banner-subtitle").fill("当日到港")
    page.locator("#banner-target").fill(product_id)
    button(page, "保存").click()
    row = page.get_by_role("row").filter(has_text=PRODUCT)
    expect(row).to_be_visible()
    button(row, "编辑").click()
    page.locator("#banner-subtitle").fill("测试轮播修改")
    page.locator("#banner-active").click()
    page.get_by_role("option", name="停用", exact=True).click()
    button(page, "保存").click()
    expect(row).to_contain_text("停用")
    page.set_viewport_size({"width": 390, "height": 844})
    check_mobile_layout(page, "banner-rows")
    page.set_viewport_size({"width": 1380, "height": 940})
    button(row, "删除").click()
    button(page, "取消").click()
    expect(row).to_be_visible()
    button(row, "删除").click()
    button(page, "确认删除").click()
    expect(row).to_have_count(0)
    print("轮播图创建、停用、取消删除及确认删除通过", flush=True)


def run(playwright):
    browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), headless=True)
    context = browser.new_context(base_url=ORIGIN, viewport={"width": 1380, "height": 940}, locale="zh-CN")
    page = context.new_page()
    errors = []
    page.set_default_timeout(10000)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("response", lambda response: print("页面请求失败", response.status, response.url.split("?")[0], flush=True)
            if response.status >= 400 and not response.url.endswith("/auth/session") else None)
    try:
        page.goto("/admin/orders?status=PAID")
        login(page)
        expect(page.get_by_role("heading", name="订单管理")).to_be_visible()
        expect(page.get_by_text("模拟支付", exact=True)).to_be_visible()
        page.reload()
        expect(page.get_by_role("tab", name="待发货")).to_have_attribute("aria-selected", "true")
        assert not page.evaluate("document.cookie.includes('seafood_admin_token')")
        # 不带 CSRF 的浏览器请求必须在业务操作前被拒绝。
        result = context.request.post("/api/admin/orders/batch-ship", data={"orderIds": []})
        assert result.status == 403 and result.json()["code"] == "CSRF_TOKEN_MISMATCH"
        print("登录、刷新、跳回原页面及会话校验通过", flush=True)
        product_id = create_product(page)
        banners(page, product_id)

        # 与后台分开的顾客会话，使用应用自带的开发登录和模拟支付。
        user = playwright.request.new_context(base_url=ORIGIN)
        auth = user.post("/api/auth/wechat-login", data={"code": "dev-smoke-" + RUN, "nickname": "测试顾客"})
        assert auth.ok, auth.status
        headers = {"Authorization": "Bearer " + auth.json()["accessToken"]}

        def buyer(path, method="GET", body=None):
            response = user.fetch("/api" + path, method=method, data=body, headers=headers)
            assert response.ok, (path, response.status, response.text()[:180])
            return response.json()

        address = buyer("/addresses", "POST", {
            "name": "测试顾客", "phone": "13800000001", "province": "福建省", "city": "厦门市",
            "district": "思明区", "detailAddress": SHIPPING, "isDefault": True,
        })[0]

        def order(quantity=1, cart=False, pay=True):
            row = {"productId": product_id, "quantity": quantity}
            if cart:
                buyer("/cart/items", "POST", row)
            data = buyer("/orders", "POST", {
                "items": [row], "fromCart": cart, "addressId": address["id"],
                "remark": REMARK, "shippingMethod": "SF",
            })
            assert data["shippingAddress"]["detail"] == SHIPPING
            if cart:
                assert buyer("/cart")["items"] == []
            if pay:
                assert buyer("/orders/" + data["id"] + "/pay", "POST")["status"] == "PAID"
            return data

        paid = order(2, cart=True)
        assert float(paid["totalAmount"]) == 102
        reminded = user.post("/api/orders/" + paid["id"] + "/remind-ship", headers=headers)
        assert reminded.status == 204
        pending = order(pay=False)
        batch = order()
        refund = order()
        buyer("/addresses/" + address["id"], "DELETE")
        print("顾客购物车、直接购买、模拟支付、删除地址后读取订单通过", flush=True)

        link(page, "订单").click()
        page.get_by_role("tab", name="待发货", exact=True).click()
        page.get_by_role("textbox", name="订单号").fill(paid["id"])
        button(page, "查询").click()
        expect(page.get_by_role("row").filter(has_text=paid["id"])).to_contain_text("顾客已催发货")
        with page.expect_download() as filtered:
            button(page, "导出 CSV").click()
        csv_text = filtered.value.path().read_text(encoding="utf-8-sig")
        assert paid["id"] in csv_text and pending["id"] not in csv_text and batch["id"] not in csv_text
        link(page, paid["id"]).click()
        page.reload()
        expect(page.get_by_text(REMARK, exact=True)).to_be_visible()
        expect(page.get_by_text(SHIPPING, exact=False)).to_be_visible()
        expect(page.get_by_text("¥102.00", exact=True)).to_be_visible()
        expect(page.get_by_text("模拟付款金额", exact=True)).to_be_visible()
        screenshot(page, "detail")
        with context.expect_page() as opened:
            link(page, "打印拣货单").click()
        sheet = opened.value
        expect(sheet.locator("body")).to_contain_text(REMARK)
        expect(sheet.locator("body")).to_contain_text(SHIPPING)
        sheet.close()
        button(page, "发货").click()
        page.locator("#carrier").fill("顺丰")
        button(page, "确认发货").click()
        expect(page.get_by_text("请同时填写承运商和物流单号")).to_be_visible()
        page.locator("#trackingNumber").fill("SF" + RUN)
        button(page, "确认发货").click()
        expect(page.get_by_text("单号 SF" + RUN, exact=False)).to_be_visible()
        assert buyer("/orders/" + paid["id"])["tracking"]["trackingNumber"] == "SF" + RUN
        assert buyer("/orders/" + paid["id"] + "/confirm-receive", "POST")["status"] == "COMPLETED"
        link(page, "← 返回订单列表").click()
        expect(page.get_by_role("textbox", name="订单号")).to_have_value(paid["id"])
        button(page, "清空筛选").click()
        with page.expect_download() as csv:
            button(page, "导出 CSV").click()
        assert paid["id"] in csv.value.path().read_text(encoding="utf-8-sig")
        print("订单筛选、刷新、明细、拣货单、发货、顾客确认收货及订单导出通过", flush=True)

        page.get_by_label("选择订单 " + batch["id"]).check()
        button(page, "批量发货").click()
        button(page, "确认发货").click()
        expect(page.get_by_label("选择订单 " + batch["id"])).to_be_disabled()
        link(page, batch["id"]).click()
        button(page, "补录物流").click()
        page.locator("#carrier").fill("中通")
        page.locator("#trackingNumber").fill("ZT" + RUN)
        button(page, "保存物流").click()
        expect(page.get_by_text("单号 ZT" + RUN, exact=False)).to_be_visible()
        page.goto("/admin/orders/" + pending["id"])
        button(page, "取消订单").click()
        button(page, "确认取消").click()
        expect(page.get_by_text("管理员取消", exact=False)).to_be_visible()
        expect(page.get_by_text("原订单金额", exact=True)).to_be_visible()
        assert buyer("/orders/" + pending["id"])["status"] == "CANCELLED"
        print("批量发货、补录物流和取消待付订单通过", flush=True)

        refund_path = "/orders/" + refund["id"]
        for approve in [False, True]:
            buyer(refund_path + "/refund", "POST", {"reason": "临时出差", "amount": refund["totalAmount"]})
            page.goto("/admin/orders/" + refund["id"])
            expect(page.get_by_text("申请退款金额", exact=True)).to_be_visible()
            button(page, "前往退款管理").click()
            expect(page.get_by_text("临时出差", exact=True)).to_be_visible()
            if approve:
                page.set_viewport_size({"width": 390, "height": 844})
                check_mobile_layout(page, "refund-rows")
                button(page, "同意").click()
                button(page, "确认同意").click()
            else:
                button(page, "拒绝").click()
                page.locator("#reject-reason").fill("请核对配送安排")
                button(page, "确认拒绝").click()
            expect(page.get_by_text("暂无待审核的退款单")).to_be_visible()
            page.set_viewport_size({"width": 1380, "height": 940})
            after = buyer(refund_path)
            assert after["status"] == ("REFUNDED" if approve else "PAID")
            if not approve:
                assert after["latestRefund"]["rejectReason"] == "请核对配送安排"
        page.get_by_role("tab", name="已拒绝").click()
        expect(page.get_by_text("请核对配送安排", exact=False)).to_be_visible()
        page.goto("/admin/orders/" + refund["id"])
        expect(page.get_by_text("原订单金额", exact=True)).to_be_visible()
        expect(page.get_by_text("模拟退款金额", exact=True)).to_be_visible()
        assert buyer("/products/" + product_id)["stock"] == 7
        print("拒绝退款、复原状态、再次申请、同意、回补库存和审核记录通过", flush=True)

        # 已发货订单只退部分运费，原订单金额、物流和库存必须保留。
        partial_path = "/orders/" + batch["id"]
        buyer(partial_path + "/refund", "POST", {"reason": "退部分运费", "amount": 8.50})
        page.goto("/admin" + partial_path)
        expect(page.get_by_text("申请退款金额", exact=True)).to_be_visible()
        expect(page.get_by_text("¥8.50", exact=True)).to_be_visible()
        button(page, "前往退款管理").click()
        button(page, "同意").click()
        button(page, "确认同意").click()
        expect(page.get_by_text("暂无待审核的退款单")).to_be_visible()
        page.goto("/admin" + partial_path)
        expect(page.get_by_text("模拟退款金额", exact=True)).to_be_visible()
        expect(page.get_by_text("¥8.50", exact=True)).to_be_visible()
        expect(page.get_by_text("¥62.00", exact=True)).to_be_visible()
        screenshot(page, "partial-refund")
        result = buyer(partial_path)
        assert result["latestRefund"]["status"] == "APPROVED" and float(result["latestRefund"]["amount"]) == 8.5
        assert result["tracking"]["trackingNumber"] == "ZT" + RUN
        assert buyer("/products/" + product_id)["stock"] == 7
        print("部分模拟退款的金额、物流保留及库存核对通过", flush=True)

        link(page, "仪表盘").click()
        expect(link(page, paid["id"])).to_be_visible()
        expect(page.get_by_role("status").get_by_text("已同意退款")).to_have_count(0)
        screenshot(page, "dashboard")
        page.get_by_role("link", name="待发货").click()
        expect(page.get_by_role("tab", name="待发货")).to_have_attribute("aria-selected", "true")
        link(page, "仪表盘").click()
        page.get_by_role("link", name="查看缺货商品").click()
        expect(page.get_by_role("tab", name="缺货")).to_have_attribute("aria-selected", "true")
        page.reload()
        expect(page.get_by_role("tab", name="缺货")).to_have_attribute("aria-selected", "true")
        link(page, "仪表盘").click()
        page.get_by_role("link", name="鱼类 ").click()
        expect(page.get_by_role("tab", name="鱼类", exact=True)).to_have_attribute("aria-selected", "true")
        expect(page.get_by_role("tab", name="全部", exact=True)).to_have_attribute("aria-selected", "true")
        expect(button(page, "编辑 " + PRODUCT)).to_be_visible()
        link(page, "仪表盘").click()
        low_stock = page.get_by_role("row").filter(has_text=PRODUCT).filter(has_text="去补货")
        link(low_stock, "去补货").click()
        expect(page.locator("#product-name")).to_have_value(PRODUCT)
        expect(page.locator("#product-stock")).to_have_value("7")
        expect(page.locator("#sku-stock-0")).to_have_value("7")
        button(page, "取消").click()
        link(page, "仪表盘").click()
        link(page, "查看全部").click()
        expect(page.get_by_role("heading", name="订单管理")).to_be_visible()
        page.set_viewport_size({"width": 390, "height": 844})
        expect(link(page, "商品")).to_be_visible()
        link(page, paid["id"]).click()
        expect(page.get_by_text(REMARK, exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        screenshot(page, "mobile")
        for label, heading, name in [
            ("商品", "商品管理", "products"), ("退款审核", "退款审核", "refunds"),
            ("轮播图", "轮播图管理", "banners"), ("仪表盘", "仪表盘", "dashboard"),
            ("订单", "订单管理", "orders"),
        ]:
            link(page, label).click()
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
            if name == "products":
                expect(button(page, "编辑 " + PRODUCT)).to_be_attached()
            if name in ("orders", "dashboard"):
                expect(link(page, paid["id"])).to_be_attached()
            check_mobile_layout(page, name)
            if name == "products":
                button(page, "编辑 " + PRODUCT).click()
                expect(page.locator("#product-name")).to_have_value(PRODUCT)
                dialog = page.get_by_role("dialog")
                assert dialog.evaluate("(d) => d.scrollWidth <= d.clientWidth + 1"), "手机宽度下编辑框超宽"
                button(page, "取消").click()
        button(page, "退出登录").click()
        expect(page.locator("#username")).to_be_visible()
        assert context.request.get("/api/admin/auth/session").status in (401, 403)
        login(page)
        expect(page.get_by_role("heading", name="仪表盘")).to_be_visible()
        assert not errors, errors
        print("仪表盘、移动布局、退出及重新登录通过", flush=True)
    except Exception:
        screenshot(page, "failure")
        print("检查失败页面", page.url, page.locator("body").inner_text()[-520:], flush=True)
        raise
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as session:
        run(session)
