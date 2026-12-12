# 🦐 海鲜商城小程序

![Coverage](https://img.shields.io/badge/coverage-80%25-brightgreen)
![Mutation](https://img.shields.io/badge/mutation-72%25-green)

微信小程序 + Spring Boot 单仓电商平台。

> **测试有效性**:行覆盖率 ≥80%(Jacoco,`check` 主链强制);变异分 ≥70%(PIT,作用 `order`/`product` 核心包)。变异测试验证"断言真的在卡行为",运行慢(~1min),不进 PR 主链,只手动 `./gradlew pitest` 或 nightly CI 触发。

## 📦 项目结构

```
seafood-miniapp/
├── frontend/      # 原生微信小程序，保留作对照
├── frontend-uni/  # uni-app + Vue 3 微信小程序 (Vite + Vitest)
├── admin-ui/      # React 管理后台，构建后由后端托管
├── backend/       # Spring Boot 单模块 (Java + MongoDB)
├── openspec/      # OpenSpec changes + specs(行为契约的 SOT)
├── docs/          # 项目文档(设计 / Runbook / 贡献指南)
└── .github/       # CI workflows(行为见 yaml 注释)
```

更多目录细节见 `CLAUDE.md` 的"项目架构"段。

## 🚀 快速开始

### 本地或云端联调

按[订单事务与管理后台联调指南](docs/operations/order-transactions.md)准备独立的 MongoDB 副本集、登录凭据和 JVM。原有独立 MongoDB 仍可使用，默认关闭订单事务。联调环境推荐开启事务，库存、订单和已购购物车行会一起提交或回滚。微信支付仍为模拟。

新建隔离测试库使用 [单节点副本集配置](docker-compose.transactions.yml)。已有托管副本集时，按[云端连接步骤](docs/operations/order-transactions.md#连接已有托管集群)改用 [外部数据库配置](docker-compose.cloud.yml)，只启动应用。两套配置择一使用。

### 管理后台

在 `admin-ui/` 运行 `npm ci` 和 `npm run build`，再打包后端。启动后访问 `http://127.0.0.1:8080/admin/`。修改页面时可以用以下命令单独启动开发服务器并代理本机接口。

```bash
cd admin-ui
VITE_BACKEND_URL=http://127.0.0.1:8080 npm run dev -- --host 127.0.0.1
```

开发入口为 `http://127.0.0.1:5173/admin/`。在本目录执行 `npm run lint` 和 `npm test` 检查后台。[后台检查清单](docs/operations/order-transactions.md#管理后台检查清单)列出了各页面的验收重点。[浏览器联调指南](docs/operations/order-transactions.md#浏览器验收)包含测试脚本和环境要求。

### 后端测试

完整 JVM 测试使用 JDK 25 和 Docker，测试库由 Testcontainers 创建。原生镜像编译和测试需要 GraalVM。

```bash
cd backend
./gradlew test                # 全部 + 报告 build/test-results/
./gradlew check               # 含 checkNoRefreshScope 静态扫描 + ArchUnit
./gradlew nativeTest          # GraalVM agent 收集 native image metadata
./gradlew test -PexcludeTags=docker   # 无 Docker 环境跳过 Testcontainers IT
```

测试分层:example-based(JUnit 5)+ **property-based**(jqwik,Sprint 5 C4)。后者对核心 domain 不变量跑随机样本逼反例:`Product.decrementStock` 数值边界、`OrderStatus` 状态机(round-trip / 终态不可流出 / 无自环)、`Sku`/`Product` 构造校验。jqwik 引擎与 junit-platform 6 并存(spike 验证兼容)。

### 小程序开发

新版见 [uni-app 启动与验收说明](frontend-uni/README.md)。在 `frontend-uni/` 运行 `npm ci` 和 `npm run dev:mp-weixin`，微信开发者工具导入 `frontend-uni/dist/dev/mp-weixin`。

### 原生前端测试

```bash
cd frontend
npm test
npm test -- --coverage
```

### API 契约(OpenAPI,Sprint 5 C2)

后端 HTTP API 的 **OpenAPI 3 spec 是后端↔前端契约的 SoT**:`backend/src/test/resources/contract/openapi.json`(由 springdoc 从真实 Controller 生成,**仅测试期**,不进 native 运行时、不在 8080 暴露)。两道闸:

- **漂移门** `OpenApiContractIT`:改了 API 但没更新契约即 fail。有意变更后重生成:
  ```bash
  CONTRACT_UPDATE=true ./gradlew test --tests "*OpenApiContractIT"   # 需 Docker(全上下文 + Mongo)
  ```
- **响应一致校验**:slice 测试用 `OpenApiContractAssert` 校验响应真符合契约声明的 schema。

前端可直接用 `openapi.json` 跑 `openapi-typescript` 生成 client(mp / admin-ui),契约双向消费。

## 🛠️ 技术栈

- 后端依赖见 [Gradle 构建配置](backend/build.gradle)，Gradle 版本见 [Wrapper 配置](backend/gradle/wrapper/gradle-wrapper.properties)
- 前端依赖见 [uni-app](frontend-uni/package.json)、[管理后台](admin-ui/package.json) 和 [原生版](frontend/package.json)
- 容器配置见 [Docker Compose](docker-compose.yml)、[原生镜像](backend/Dockerfile) 和 [JVM 镜像](backend/Dockerfile.jvm)
- JDK 与 Node.js 的测试版本见 [CI 配置](.github/workflows/ci.yml)

## 📖 文档

- [CLAUDE.md](CLAUDE.md) — AI 编程工具的项目级指引(开发规则 / 测试要求 / 性能预算 / 常见坑 / 可观测性)
- [`docs/`](docs/) — 设计与运营文档(`DESIGN.md` 设计系统,`runbooks/` 运维手册,等)
- [`openspec/specs/`](openspec/specs/) — 系统行为契约的 single source of truth(`admin-ui` / `auth` / `backend-api` / `mini-program` / `developer-docs` / `metrics-export` / `structured-logging`)
- [`.github/workflows/`](.github/workflows/) — CI pipeline 行为与触发条件(见各 yaml 注释)

## 🔭 Operations

### Metrics 端点(Prometheus 文本格式)

Management 端口 `9090` 暴露 `/actuator/prometheus`(物理隔离于业务端口 `8080`,容器内可达)。

`prometheus.yml` 最小可用 scrape 段(由 Task #7 实施者扩展):

```yaml
scrape_configs:
  - job_name: seafood-backend
    metrics_path: /actuator/prometheus
    static_configs:
      # 容器内 DNS,k8s / docker compose 都能解析
      - targets: ['seafood-backend:9090']
```

### 业务 counters

5 个 ApplicationService 边界埋点 — 详见 [CLAUDE.md "可观测性"段](CLAUDE.md#可观测性openspec-setup-observability-stack-pr-1pr-2pr-3):

| Counter | Tags | 含义 |
|---|---|---|
| `orders.created` | `paymentMethod` | 下单成功次数 |
| `orders.cancelled` | `reason` (user/timeout/admin/other) | 取消次数 |
| `orders.paid` | `paymentMethod`,`amountBucket` (lt100/100to500/500to2000/gte2000) | 支付成功 + 金额分桶 |
| `products.queried` | `category` (5 个 sealed interface) | 商品浏览次数 |
| `users.login.attempts` | `result` (success/failed/locked) | 登录尝试次数 |

示例 PromQL(过去 5min 订单数 / 平均订单金额 / 登录失败率):

```promql
# 5min 内下单数
sum(rate(orders_created_total[5m]))

# 5min 内订单平均金额(用 bucket 中点估计)
sum(rate(orders_paid_total[5m]) * on() group_left() label_replace(
  vector(50, 300, 1250, 3000),
  "amountBucket", "$1", "le", "350", "550", "2050", "+Inf"
)) / sum(rate(orders_paid_total[5m]))

# 5min 登录失败率
sum(rate(users_login_attempts_total{result="failed"}[5m]))
  / sum(rate(users_login_attempts_total[5m]))
```

### 日志 schema

prod profile 输出 Logstash JSON 单行;Loki/ES/SLS 直消费:

```json
{
  "@timestamp": "2026-06-08T11:24:21.123Z",
  "@version": "1",
  "level": "INFO",
  "level_value": 20000,
  "logger_name": "com.seafood.order.application.OrderService",
  "thread_name": "tomcat-handler-0",
  "message": "order created: o-123",
  "requestId": "01931a45-7c80-7000-9b3e-3f8a1c5e4d20",
  "tags": ["COMMONS-LOGGING"]
}
```

dev profile 保留人类可读 pattern + `[<requestId>]` 段。`LOG_FORMAT=json` 环境变量在任意 profile 下强制切 JSON。

### 故障排查

`/actuator/prometheus` 不可达? 跳 [`docs/runbooks/actuator-prometheus-unreachable.md`](docs/runbooks/actuator-prometheus-unreachable.md) 跑 5 步排查。

## 📝 License

MIT
