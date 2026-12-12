# 订单事务与管理后台联调

## 选择环境

| 运行环境 | 订单事务 | 用途 |
| --- | --- | --- |
| 现有独立 MongoDB | 默认关闭 | 保留原来的开发方式，无法保证多文档同时提交 |
| 本机或云端开发机上独立的 MongoDB 7 单节点副本集 | 开启 | 验证并发下单、取消、发货和模拟退款，不具备多节点容灾能力 |
| 已有托管副本集或分片集群 | 验证连接后显式开启 | 使用服务商提供的连接串、网络访问控制、认证、TLS、备份及故障切换 |

`SEAFOOD_ORDERS_TRANSACTIONS=true` 时，后端启动时检查 MongoDB 的 `hello` 响应。连接到独立实例会启动失败。

两种模式都会在写入时核对订单状态。对于同一笔已付款订单，发货和发货前退款同时提交时只有一方能成功。补录物流不能覆盖已有单号。同一退款申请只接受一次审核，重复点击不会再次回补库存。遇到 HTTP 409 时，先刷新订单和退款详情，再按当前状态操作。

关闭事务后，订单写入失败时，服务会尝试清理本次未关联的退款申请或恢复待审核状态。独立实例仍无法保证多文档写入同时提交。进程中断、网络超时或存储故障后，需按订单号核对退款记录、库存、购物车和物流，再决定是否需要人工处理。

**以下步骤仅用于隔离测试库。** 先确认端口及数据库卷没有被占用。不要把业务库原卷直接挂到测试副本集。已有业务数据先做备份和恢复演练，在独立环境验证后再安排切换。这里不会自动迁移现有数据。

## 启动测试副本集

需要 Docker Compose 2.24.4 或更高版本、JDK 25、Node.js 和 npm。在仓库根目录的同一个 Bash 会话中执行以下命令。也可以由云端环境直接注入三项凭据，保留已有的测试密码。Compose 读取的 `.env` 不会自动导出给宿主机的 JVM。

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
export JWT_ADMIN_SECRET="$(openssl rand -hex 32)"
export ADMIN_BOOTSTRAP_USERNAME=admin
export ADMIN_BOOTSTRAP_PASSWORD="$(openssl rand -hex 24)"
export MONGODB_PORT=27018
compose_args=(-p seafood-tx-dev -f docker-compose.yml -f docker-compose.transactions.yml)
docker compose "${compose_args[@]}" up -d --wait mongodb
docker compose "${compose_args[@]}" exec -T mongodb mongosh --quiet \
  --eval 'const h=db.hello(); print(h.setName, h.isWritablePrimary)'
```

期望输出 `rs0 true`。首次运行时健康检查初始化 `rs0` 并等待主节点选举。宿主机通过回环端口访问，容器内使用 `mongodb:27017`。测试实例没有启用数据库认证，请勿对外开放端口。

事务配置为测试数据使用 `mongodb_rs_data` 和 `seafood_rs_uploads` 两个独立卷。请保留独立的项目名，避免 Compose 重建其他环境的容器。需要直接启动已打包的原生后端时，可用同一组 `compose_args` 运行 `docker compose "${compose_args[@]}" up -d --no-build backend`。该配置将后端绑定到 `127.0.0.1`，默认端口 8080，可用 `SEAFOOD_DEV_PORT` 改为其他空闲端口。历史文件 `docker-compose.native.yml` 针对早期微服务架构，当前联调无需加载。

## 启动后端和管理后台

先构建后台，再用 Gradle 将静态文件放进应用包。以下命令只监听本机。上传文件使用独立临时目录。若要自动跑下文的浏览器验收，启动前仅在本机测试环境设置 `export SECURITY_RATE_LIMIT_REQUESTS_PER_MINUTE=800`。

```bash
(cd admin-ui && npm ci && npm run build)
(cd backend && bash gradlew bootJar -x processAot -x processTestAot)

export MONGODB_URI="mongodb://127.0.0.1:${MONGODB_PORT}/seafood?replicaSet=rs0&directConnection=true"
export SPRING_MONGODB_URI="$MONGODB_URI"
export SEAFOOD_ORDERS_TRANSACTIONS=true
export SEAFOOD_UPLOAD_DIR="$(mktemp -d)"
export SERVER_ADDRESS=127.0.0.1 MANAGEMENT_SERVER_ADDRESS=127.0.0.1
export PORT=8080 MANAGEMENT_SERVER_PORT=9090
export ADMIN_COOKIE_SECURE=false WECHAT_ENABLED=false
java -jar backend/build/libs/seafood-backend-2.0.0-SNAPSHOT.jar
```

在另一个终端执行 `curl -fsS http://127.0.0.1:9090/actuator/health` 和 `curl -fsS 'http://127.0.0.1:8080/api/products?page=0&size=10'`。空库返回空商品列表是正常的。管理入口为 `http://127.0.0.1:8080/admin/`，用户名和密码取自上面的环境变量。切换到独立 Vite 开发服务器时见[仓库首页](../../README.md#管理后台)。

验证后结束 Java 进程，再执行 `docker compose "${compose_args[@]}" down`。默认保留数据库卷。临时图片目录需另行清理，重新启动要复用图片时请保留同一个目录。

## 镜像验收与图片持久化

在 Linux 上使用 GraalVM 社区版 JDK 25、C 编译器、zlib 开发包和 Docker Compose 2.24.4 以上版本。先导出前面列出的三项测试凭据。以下脚本自动创建独立项目、单节点副本集及本机随机端口，检查健康状态、接口、后台页面、脚本与样式、监控指标和管理员 Cookie。它会创建一件商品，核对列表、分类统计和低库存预警，再删除测试商品。随后上传一张测试图片，重建后端并逐字节比对，退出时清理自己的测试数据卷。

```bash
(cd admin-ui && npm ci && npm run build)
(cd backend && bash gradlew nativeCompile)
docker build -t seafood-backend:local-verify backend
SEAFOOD_SMOKE_IMAGE=seafood-backend:local-verify bash backend/scripts/native-smoke.sh
```

开发机使用普通 JDK 25 时，可以直接打包 JVM 镜像。该镜像从 `build/libs` 读取 Gradle 生成的可执行 JAR，运行用户与原生镜像一致。若保留了多个版本的 JAR，通过 `--build-arg JAR_FILE=build/libs/具体文件名.jar` 指定版本。

```bash
(cd admin-ui && npm ci && npm run build)
(cd backend && bash gradlew bootJar -x processAot -x processTestAot)
docker build -t seafood-backend:jvm -f backend/Dockerfile.jvm backend
SEAFOOD_SMOKE_RUNTIME=jvm bash backend/scripts/native-smoke.sh
```

需要完整的桌面、窄屏和 uni-app 联调时，先按下文安装 Python Playwright、Chromium 和 `frontend-uni` 依赖。在上述任一验收命令开头加上 `SEAFOOD_VERIFY_CLIENTS=true`，例如 `SEAFOOD_VERIFY_CLIENTS=true SEAFOOD_SMOKE_RUNTIME=jvm bash backend/scripts/native-smoke.sh`。只有该次测试会提高临时后端的请求限额并使用模拟登录。正常服务不应使用测试限流配置。

完整联调在删除顾客的地址簿记录并拒绝退款后，会重新创建 MongoDB 和后端容器，复用测试卷。脚本从管理后台重新读取订单，核对地址、备注、实付金额、物流和库存，确认它们与重建前完全一致。

在 GitHub Actions 中也可以手动运行 `Native (GraalVM + Distroless)`，勾选 `verify_clients`。该选项在运行器内启动一次性数据库和后端，执行同一套浏览器与 uni-app 联调，不连接业务数据库。常规推送和合并请求的原生检查只执行基础验收。

正式 Compose 的后端镜像名为 `seafood-backend:native`，构建上下文只打包预先编译好的程序。每次修改后台页面后都要**先构建后台，再编译后端**。新建的 `seafood_uploads` 卷从镜像内的 `/app/var/seafood/uploads` 目录继承 UID/GID 65532。Docker 本机卷不能替代异机备份。不要在业务项目执行带 `--volumes` 的清理命令。

**从旧版内存盘升级**时，先暂停上传，在停止或重建容器前把图片复制到独立备份目录，例如 `docker cp seafood-backend:/app/var/seafood/uploads/. ./uploads-backup/`。核对文件清单和校验值，再将原目录结构恢复到新卷，确保运行用户 65532 可读写，抽查旧商品图片后再开放上传。新镜像不会自动迁移旧容器内存盘中的文件，也不会修改已有卷的属主。

## 连接已有托管集群

已有托管测试库时可用以下方式运行**已打包的原生镜像**。通过云端密钥管理注入 `MONGODB_URI`、两组 JWT 密钥和管理员密码。以下配置只启动后端，强制开启事务，使用给定连接串设置两处数据库变量，默认仅绑定本机业务端口。不要与 `docker-compose.transactions.yml` 同时加载。缺少连接串时命令会失败，避免误用默认库。

```bash
export ADMIN_COOKIE_SECURE=true
cloud_args=(-p seafood-cloud-dev -f docker-compose.yml -f docker-compose.cloud.yml)
docker compose "${cloud_args[@]}" config --services
docker compose "${cloud_args[@]}" up -d --no-build backend
```

`config --services` 应只列出 `backend`。避免在共享日志中输出含密钥的完整 Compose 配置。需要 JVM 镜像时在 `-f docker-compose.cloud.yml` 前加 `-f docker-compose.jvm.yml`。切换到真实微信登录需要设置 `WECHAT_ENABLED=true`、`WECHAT_APPID` 和 `WECHAT_SECRET`。仅在需要手机号授权且具备对应权限时开启 `WECHAT_PHONE_BINDING_ENABLED`。这些选项不改变支付模拟行为。开发登录允许测试代码，服务应限制在测试网络内。

1. 在后端部署环境中将 `SPRING_MONGODB_URI` 和 `MONGODB_URI` 设为同一条带数据库名的托管连接串。使用服务商指定的副本集发现方式。上例的 `directConnection=true` 仅用于本机访问 Docker 内的单节点。托管环境无需启动上述 MongoDB 容器或加载副本集覆盖文件。
2. 分别注入两组不同的 JWT 密钥，每组至少 32 字节，并设置管理员初始密码。启用 `SEAFOOD_ORDERS_TRANSACTIONS=true`，先核对健康检查和应用日志，再在测试库运行下单验收。不要把数据库凭据和管理员密钥放进前端构建变量或 Git。
3. 后台通过 HTTPS 提供服务时设置 `ADMIN_COOKIE_SECURE=true`。同源代理需转发 `/admin/`、`/assets/` 和 `/api/`。管理端口仅限内部访问。后台登录使用 HttpOnly Cookie，页面刷新通过会话接口恢复，写请求需带对应会话的 CSRF 令牌。
4. 为 `SEAFOOD_UPLOAD_DIR` 提供持久可写存储并备份。单张商品图上限 5 MB，每批最多 9 张，反向代理的请求体上限需允许 46 MB。基础 Compose 用独立数据卷保存图片，同一台主机重建后端时沿用该卷。多实例部署需要共享存储或对象存储。微信小程序的 `VITE_API_BASE_URL` 和图片域名配置见 [uni-app 说明](../../frontend-uni/README.md)。
5. 切换回旧环境前暂停写入并核对两边的订单、库存、退款和购物车。切换数据库连接不会同步切换期间新增的记录。微信支付及退款仅模拟状态变更，开发登录与模拟操作不能用于真实交易。

## 管理后台检查清单

| 页面 | 验收重点 |
| --- | --- |
| 登录与会话 | 从订单详情跳转登录，成功后回到原订单。刷新可复用短期会话。密码错误时保留用户名，账户锁定和普通限流按服务端剩余时间提示。退出后重新访问需登录。 |
| 仪表盘 | 今日订单数按 UTC+8 的下单时间计算。成交额和客单价只计入已付款、已发货和已完成的订单。待发货统计包含往日未发货订单。销量排行统计最近 500 单。点分类数量可核对该分类的全部商品，包含缺货和已下架商品。 |
| 商品 | 点击缺货卡片后列表只显示缺货状态，预警排除已下架商品。分类、状态、翻页和导出使用同一筛选条件。点击「去补货」直接打开对应商品。保存旧表单遇到库存变动时请重新打开核对。 |
| 商品图片与轮播 | 测试多图上传、切换封面、复制商品、启停轮播和取消删除。复制品初始库存为零。有关联订单或轮播时需保留商品记录。 |
| 订单与拣货 | 从待发货入口核对催发货标记、收件快照、买家备注、明细和金额。收件信息只在需拣货或查看订单时展示。导出沿用订单号和状态筛选，至多 500 单。 |
| 发货与售后 | 后台顶部标示模拟支付。订单详情区分原订单金额、申请退款金额和已同意的模拟退款金额。确认单笔或批量发货，补录快递，顾客收货后申请退款。核对拒绝原因、重新申请、审核历史和是否回补库存。 |
| 窄屏 | 390 像素宽度下检查导航、表格内容、商品编辑弹窗和退款弹窗，主要操作不依赖横向滚动。 |

登录与接口限流使用服务端看到的连接来源地址。云端如经统一反向代理，需要核对该地址和限流范围，避免不同操作员共用一份请求配额。请勿直接信任公网传入的转发头。

## 浏览器验收

`scripts/smoke-admin.py` 使用 Chromium 操作真实后台页面，另用独立顾客 API 会话完成购物车、模拟支付和收货。它会写入用户、商品、图片和订单，并执行发货、退款、删除等操作。**只连接本机、可丢弃的空测试库**，不要通过本地代理连接生产系统。已有数据较多时，自动化用例创建的商品可能不在列表首页或库存预警的前十名。

批量自动操作可能触发默认的管理员每分钟限流。可以用同一 Bash 会话将 Java 命令放到后台运行，保留相同的 `ADMIN_BOOTSTRAP_PASSWORD`。等待健康检查通过后执行以下命令。

```bash
python3 -m venv /tmp/seafood-browser-venv
source /tmp/seafood-browser-venv/bin/activate
python3 -m pip install playwright
python3 -m playwright install chromium
SEAFOOD_SMOKE_PORT=8080 python3 scripts/smoke-admin.py
```

已有本地 Chromium 时，可跳过浏览器安装，改为设置 `CHROMIUM_PATH` 为可执行文件的绝对路径。可选 `SEAFOOD_SMOKE_SCREENSHOTS` 为本地截图目录，截图会包含测试订单信息。

验收覆盖登录与刷新、商品多图和默认规格、复制、补货入口、轮播图、购物车结算、模拟付款、修改地址簿后的订单快照、催发货、打印、发货、补录快递单号、顾客确认收货、取消、拒绝并再次申请退款、同意退款、库存、报表、CSV 导出、窄屏布局和退出登录。模拟支付不会向微信发起扣款，发货提醒仅在后台显示。

## 用 uni-app 直接联调

在同一隔离测试环境，保留管理员测试凭据，使用 Node.js 24 在仓库根目录执行。此命令单独运行，常规 `npm test` 不访问联调库。

```bash
(cd frontend-uni && npm ci && SEAFOOD_SMOKE_PORT=8080 npm run test:checkout)
```

脚本将 `uni.request` 转为本机 HTTP 请求，并模拟存储、确认框和导航。它调用 uni-app 开发者登录、虚拟手机号绑定、购物车、下单确认页、订单与支付模块。测试会模拟一次访问令牌过期响应，向真实后端续期后重新读取购物车。每次都会创建两件测试商品及一位顾客，在购物车页面取消勾选一件，刷新后通过页面事件传递商品和地址，核对连点提交、配送费及满减、模拟付款、立即购买后取消、库存、地址删除、备注、催发货、发货与收货、已完成订单退款被拒后的状态与原因，最后验证清空购物车。微信平台渲染、授权和真机网络仍需在微信开发者工具及设备上验证。

新版小程序通过 `POST /api/users/me/phone` 绑定手机号，旧版的 PATCH 入口仍可使用。请先升级后端。在 `WECHAT_ENABLED=false` 的隔离环境中，使用 `npm run dev:mp-weixin` 生成的开发包，选择「开发者登录」后可以绑定测试手机号或跳过。普通发布包及只设置 `VITE_MOCK_PAYMENT=true` 的构建都不显示开发者登录。

## 数据一致性验收

```bash
(cd backend && bash gradlew check)
(cd admin-ui && npm run lint && npm run test:coverage)
(cd frontend-uni && npm ci && npm run type-check && npm test && npm run build:mp-weixin && npm run verify:mp-weixin)
```

普通 JDK 25 可以执行完整的 JVM 测试。后端使用 Docker 启动一次性 MongoDB，监控测试也使用独立副本集。构建原生可执行文件时需使用 GraalVM。可用 `bash gradlew test --tests '*CheckoutIT'` 单跑订单集成测试。

- 购物车结算校验商品与数量，按服务端价格计算。交易成功只移除本次购买行。两次并发提交同一购物车只能创建一笔订单。立即购买不清空购物车。
- 地址簿记录变化不影响已下单的收货快照。旧订单若没有地址，后台会提示发货前核实。用户备注最多 50 字。
- 事务模式下，清购物车、保存退款或恢复库存失败时，相关订单写入也会回滚。遇到写冲突先刷新。若网络中断、提交结果未知，先查订单再决定是否重试，尤其是立即购买。
- 只允许取消待付款订单。拒绝退款后恢复申请前的状态并保留原因。只有未发货的整单退款自动回补库存，已发货的商品需商家核对退货后再入库。沿用现有售后规则，部分退款获批也会结束订单，详情分别列出原订单金额与退款金额。下单暂时使用首个规格的库存。
- 批量发货按订单分别处理。部分失败时核对失败订单，已成功的订单不重复发货。承运商和单号一起填写，已发货且无单号时可后补。
