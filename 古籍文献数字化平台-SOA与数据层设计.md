# 地方古籍文献数字化平台 · 面向服务架构（SOA）与数据层设计

> **版本** v1.0 ｜ **日期** 2026-11-20 ｜ **状态** 设计交付稿（工程周期 ② 架构设计）  
> **配套文件** `project-engineering-file.md` —— 工程档案：10 条 ADR、接口约定登记、模块进度、风险与待办  
> **事实纪律** 文中所有未由题目给定、未经官方文档核实的版本号、性能数字与合规口径均标注「待核实」，不作既定事实引用。

---

## 目录

- [0. 设计前提](#0-设计前提)
- [1. 面向服务设计（问题 1）](#1-面向服务设计问题-1)
- [2. 数据层概念与逻辑模型设计（问题 2）](#2-数据层概念与逻辑模型设计问题-2)
- [3. 已知风险](#3-已知风险)
- [4. 附录：架构决策索引](#4-附录架构决策索引)
- [5. 下次工程卡](#5-下次工程卡)

---

## 0. 设计前提

### 0.1 题目约束回顾

| 编号 | 业务约束（必须遵守）                     |
| -- | ------------------------------ |
| C1 | 古籍影像大图、OCR 文本、结构化元数据**分开存储**   |
| C2 | 古籍分**开放 / 校内访问 / 涉密管控**三类，权限隔离 |
| C3 | OCR 识别、实体标注是**独立能力**，可被其他服务复用  |
| C4 | 支持**操作留痕**：谁、何时、修改了哪条古籍记录      |
| C5 | 不允许紧耦合：未来**可替换 OCR 引擎、可更换数据库** |

附加要求：平台不要求一次性重构；后续支持新增地方志、族谱等资源类型；对接学校图书馆门户与学术成果系统。

### 0.2 显式假设（诊断闸门）

题目已给出充分业务约束，但未给出规模、团队与技术栈。按「先给一版并显式标注假设」处理，不打断交付；以下假设需用户确认。

| 维度 | 题目给定                  | 本设计采用（待确认）                                            |
| -- | --------------------- | ----------------------------------------------------- |
| 规模 | 未给                    | 校内早期平台，日活 < 1 万、峰值 QPS 十几；影像累计 TB 级但访问低频              |
| 团队 | 未给                    | 3-5 人全栈小团队，**无专职运维**；语言栈待定                            |
| 阶段 | "不要求一次性全部重构"、后续新增资源类型 | MVP 优先、分期演进                                           |
| 约束 | 5 条业务约束 + 上层系统对接      | 校内私有化部署、预算有限                                          |
| 合规 | "涉密管控"                | 密级定义与保密资质**需以学校保密 / 档案管理规定及现行法规核实**；本设计只做技术隔离，不替代合规认定 |

### 0.3 核心决策：服务拆分粒度（二选一）

|      | **方案 A · 逻辑服务化 + 物理模块化单体** ✅ 推荐 | 方案 B · 物理分离的多服务 / 微服务        |
| ---- | ------------------------------- | ---------------------------- |
| 做法   | 按 SOA 契约定义服务边界与数据归属，先以少量进程部署    | 每个服务独立进程、独立库、独立发布            |
| 适用场景 | 3-5 人、边界未稳、无运维；题目明确分期演进         | 团队 ≥ 10 人、边界稳定、有 CI/CD 与链路追踪 |
| 代价   | 边界靠代码评审纪律维持                     | 分布式事务、网络开销、排障成本陡增            |
| 主要风险 | 后期不自律会退化为「大泥球」                  | 小团队过早微服务，运维直接拖垮交付            |

**推荐方案 A**，但服务边界按方案 B 的标准设计（契约化 + 数据私有），未来按「**先拆数据边界，再拆服务**」逐拆，避免共享数据库的伪服务化。

> **切换触发条件**：OCR / 检索需要独立扩缩容，或两个小组发布互相阻塞，或团队扩到 10 人以上并配有专职运维。

---

## 1. 面向服务设计（问题 1）

### 1.1 服务边界划分原则

1. **按业务能力划分**，不按技术分层划分（controller / service / dao 只是服务内部层次）。
2. **数据归属唯一**：每张表只有一个服务拥有写权，跨服务只能经契约或事件副本访问。
3. **算法能力与业务规则分离**：识别、标注等原子能力不含审核、密级、流程语义。
4. **编排层不持久化业务实体**，只保存流程实例状态；需要改主表一律调用元数据服务契约。
5. **依赖单向**：编排 → 业务 → 基础能力；横向互调走契约，禁止循环依赖。

### 1.2 核心服务清单（三层）

| 层级         | 服务              | 职责（一句话）                                           | 私有数据 / 存储               | 主要复用方          |
| ---------- | --------------- | ------------------------------------------------- | ----------------------- | -------------- |
| **基础能力服务** | 影像存储服务          | 大图分片上传、缩略图派生、私有桶短时效签名 URL、校验和去重                   | 对象存储 + `image_file` 元数据 | 元数据、编排、OpenAPI |
|            | OCR 识别服务        | 影像 → 结构化文本 + 坐标 + 置信度，经 `OcrEnginePort` 适配器调用具体引擎 | 无业务库，仅作业状态              | 加工编排、外部系统      |
|            | 实体标注服务          | 文本 → 人物 / 地名 / 时间 / 官职实体及位置，**不含审核规则**            | 无业务库                    | 加工编排、专题汇编、外部系统 |
|            | 全文检索服务          | 维护可重建的索引副本，提供检索与聚合                                | 检索引擎（派生视图）              | 检索编排、OpenAPI   |
|            | 认证与权限服务         | 用户 / 角色 / 密级策略、令牌校验、资源级授权判定                       | `sys_user` 等权限表         | 全部服务（经网关）      |
|            | 审计日志服务          | 消费事件写「谁 / 何时 / 改了哪条」，只增不改                         | `operation_log`         | 全部服务（异步）       |
| **业务服务**   | 古籍元数据服务         | 著录、密级、状态机、生命周期；**主表唯一写权**                         | `ancient_book`          | 编排、OpenAPI     |
|            | 标注审核服务          | 校对任务分派、人工标注、审核通过 / 驳回、版本管理                        | `annotation`            | 编排、专题汇编        |
|            | 专题汇编服务          | 专题定义、筛选组装、导出脱敏、下载审批                               | `compilation`           | 检索编排、OpenAPI   |
|            | 成果共享 OpenAPI 服务 | 对上层系统的稳定契约、API Key / 配额、防腐层与字段裁剪                  | 对外授权表                   | 图书馆门户、学术成果系统   |
| **编排服务**   | 数字化加工编排服务       | 上传 → OCR → 预标注 → 待审 → 发布的 Saga 状态机与补偿             | 仅流程实例状态                 | 管理员端           |
|            | 检索浏览编排服务        | 组合鉴权 + 检索 + 元数据 + 影像 URL，按角色裁剪视图                  | 无业务数据                   | 访客 / 研究员 / 门户  |

> 服务注册发现、API 网关、MQ 事件总线属于**基础设施**，不计入服务清单。

### 1.3 分层架构图

```mermaid
flowchart TB
  GW["接入层 · API 网关<br/>统一鉴权 / 限流 / 路由 / 密级前置过滤"]

  subgraph ORCH["编排服务 · 组合流程，不持久化业务实体"]
    O1["数字化加工编排<br/>Saga 状态机"]
    O2["检索浏览编排<br/>视图组合与裁剪"]
  end

  subgraph BIZ["业务服务 · 拥有领域数据与业务规则"]
    B1["古籍元数据<br/>主表唯一写权"]
    B2["标注审核<br/>校对与审核流"]
    B3["专题汇编<br/>数据集导出"]
    B4["成果共享<br/>OpenAPI 防腐层"]
  end

  subgraph CAP["基础能力服务 · 无业务语义、无状态、可复用"]
    F1["影像存储"]
    F2["OCR 识别<br/>引擎适配器"]
    F3["实体标注"]
    F4["全文检索<br/>索引副本"]
    F5["认证与权限"]
    F6["审计日志"]
  end

  subgraph DATA["数据层 · 三类数据分离存储（C1）"]
    D1[("对象存储<br/>影像大图")]
    D2[("文本对象 + 检索引擎<br/>OCR 全文")]
    D3[("关系数据库<br/>结构化元数据 / 日志")]
  end

  MQ["MQ 事件总线<br/>异步：ocr.completed / book.updated / audit.logged"]

  GW --> O1
  GW --> O2
  O1 --> B1
  O1 --> B2
  O2 --> B3
  O2 --> B4
  B1 --> F5
  O1 --> F2
  O1 --> F3
  B2 --> F3
  B4 --> F4
  F1 --> D1
  F2 --> D2
  F4 --> D2
  B1 --> D3
  B2 --> D3
  B3 --> D3
  F6 --> D3
  B1 -.领域事件.-> MQ
  O1 -.领域事件.-> MQ
  MQ -.异步消费.-> F6
  MQ -.异步消费.-> F4
```

等价的纯文本数据流（便于复制到不支持 Mermaid 的环境）：

```text
[访客 / 研究员 / 管理员 / 图书馆门户] → HTTPS → [API 网关: 鉴权·限流·密级前置过滤]
   ↓ 同步契约（REST / OpenAPI）
[编排层: 数字化加工编排 | 检索浏览编排] ──发领域事件──> [MQ 事件总线]
   ↓ 同步契约                                              ↑ 异步消费
[业务层: 古籍元数据 | 标注审核 | 专题汇编 | 成果共享]     [基础层: 审计 / 索引]
   ↓ 同步契约
[基础层: 影像存储 | OCR 识别 | 实体标注 | 全文检索 | 认证权限 | 审计日志]
   ↓ 各自写自己的存储（数据流已画到存储层）
[对象存储: 影像大图]  [文本对象 + 检索引擎: OCR 全文]  [关系库: 结构化元数据 / 日志]
```

### 1.4 职责不重叠辨析（评分要点）

| 易混对               | 边界裁定                                                        |
| ----------------- | ----------------------------------------------------------- |
| 实体标注服务 vs 标注审核服务  | 前者只输出算法结果（实体 + 位置 + 置信度）；后者只管人工任务、校对、审核流转与版本。**算法升级不动业务规则** |
| 全文检索服务 vs 古籍元数据服务 | 检索服务只有主数据的**索引副本**，不写主表、不做密级裁决；密级过滤条件由权限服务给出后下推             |
| 编排服务 vs 业务服务      | 编排服务只存 `flow_instance` 状态；任何对 `ancient_book` 的写入必须经元数据服务契约  |

### 1.5 接口契约（任选 2 个服务，JSON 风格示意）

> 前提：契约与语言、数据库无关；`requestId` 全局幂等；`traceId` 全链路透传；`operatorId` 由网关注入，禁止客户端自传。以下为**示意**（含注释便于阅读），非严格 JSON。

#### 契约 A · OCR 识别服务（基础能力服务，异步作业）

```jsonc
// POST /v1/ocr/jobs
入参 {
  "requestId":     "string, 必填, 幂等键",
  "imageRef":     { "bucket": "string 必填", "objectKey": "string 必填", "checksumSha256": "string 必填" },
  "engineProfile": "string 必填, 逻辑引擎名；引擎私有参数不进契约（支撑 C5 换引擎）",
  "lang":          "string 选填, 默认 zh-classical",
  "options":      { "layout": "boolean", "withConfidence": "boolean" },
  "callbackTopic": "string 选填"
}
出参 202 {
  "jobId": "string",
  "status": "QUEUED | RUNNING | SUCCEEDED | FAILED",
  "acceptedAt": "datetime",
  "pollUrl": "string"
}
结果事件 ocr.completed.v1 {
  "jobId": "string", "requestId": "string",
  "engineProfile": "string", "engineVersion": "string",
  "pages": [{
    "pageNo": "int",
    "textUri": "string, 指向文本对象（正文不入库）",
    "blocks": [{ "text": "string", "bbox": "[4 float]", "confidence": "float" }]
  }],
  "avgConfidence": "float", "finishedAt": "datetime"
}
异常 {
  "code": "40001 | 40401 | 40901 | 42201 | 42901 | 50301",
  "message": "string", "retryable": "boolean", "traceId": "string"
}
```

| 错误码   | HTTP | 含义                   | retryable |
| ----- | ---- | -------------------- | --------- |
| 40001 | 400  | 参数校验失败               | false     |
| 40401 | 404  | 影像对象不存在              | false     |
| 40901 | 409  | `requestId` 重复且参数不一致 | false     |
| 42201 | 422  | 引擎名未注册 / 不支持         | false     |
| 42901 | 429  | 限流                   | true      |
| 50301 | 503  | 引擎暂不可用               | true      |

幂等性：以 `requestId` 幂等；消费端以 `jobId` 幂等。依赖：影像存储服务（同步取签名 URL）；结果由 MQ 异步发布。

#### 契约 B · 古籍元数据服务（业务服务，同步）

```jsonc
// POST /v1/books
入参 {
  "requestId":    "string 必填, 幂等键",
  "bookNo":      "string 必填, 业务唯一号",
  "title":       "string 必填",
  "resourceType":"string 必填, 字典编码（古籍 / 地方志 / 族谱）",
  "accessLevel": "OPEN | CAMPUS | RESTRICTED 必填",
  "dynasty":     "string 选填", "author": "string 选填",
  "categoryId":  "bigint 选填",
  "metadataExt": "object 选填, 差异化著录字段"
}
出参 201 {
  "bookId": "bigint", "bookNo": "string", "accessLevel": "string",
  "status": "DRAFT", "version": 1, "createdAt": "datetime"
}
异常 {
  "code": "40001 | 40101 | 40301 | 40901 | 40902 | 42201",
  "message": "string", "retryable": "boolean", "traceId": "string"
}
```

| 错误码   | HTTP | 含义               | retryable   |
| ----- | ---- | ---------------- | ----------- |
| 40001 | 400  | 参数校验失败           | false       |
| 40101 | 401  | 未认证              | false       |
| 40301 | 403  | 无权设定该密级          | false       |
| 40901 | 409  | `bookNo` 重复      | false       |
| 40902 | 409  | 乐观锁版本冲突（PUT 接口）  | true（重取后重试） |
| 42201 | 422  | 资源类型 / 元数据模板校验失败 | false       |

依赖：统一权限服务（同步鉴权）；审计日志服务（异步事件 `book.created.v1` / `book.updated.v1`）。  
版本约定：不兼容变更开 `/v2`，不破坏 `/v1`；错误码携带 `retryable`，供调用方机械决策重试。

### 1.6 解耦机制

**五条业务约束 → 设计落点对照**

| 约束                 | 落点                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------- |
| C1 三类数据分开存         | 三个独立服务 + 三类存储，仅以 `book_id` / `image_id` 关联                                               |
| C2 三级密级隔离          | 权威密级在 `ancient_book`；**仓储层强制注入密级谓词**；检索索引同步携带密级；`RESTRICTED` 需逐条 ACL + 私有桶签名 URL         |
| C3 OCR / 标注可复用     | 下沉为无状态基础能力，不感知古籍业务，契约只暴露通用结构                                                             |
| C4 操作留痕            | 业务变更与 outbox 事件同事务 → 审计服务异步落 `operation_log`（只增不改、按时间分区）                                 |
| C5 可换 OCR 引擎 / 可换库 | `OcrEnginePort` 适配器；`Repository` 端口 + Database per Service；契约不暴露自增 ID、库专有类型与 offset 分页语义 |

**其余解耦手段**

| 手段                   | 作用                                                     |
| -------------------- | ------------------------------------------------------ |
| 契约优先（Contract-First） | 服务间只依赖 OpenAPI / 事件 schema 与版本，不依赖实现语言、内部类与库表          |
| Database per Service | 禁止跨服务直接查表；共享数据库的「伪 SOA」换库时必然全站改动                       |
| 端口与适配器（六边形）          | `OcrEnginePort` 隔离具体引擎；`CatalogRepository` 隔离 ORM / 驱动 |
| 事件驱动                 | 生产者不感知消费者；新增下游（如新增地方志类型）只加订阅者，上游零改动                    |
| 服务注册发现 + 无状态         | 按逻辑服务名寻址，不绑 IP；可水平扩展                                   |
| 防腐层（ACL）             | 成果共享 OpenAPI 做契约翻译、字段裁剪与脱敏，内部模型不被外部系统污染                |
| 幂等 + 重试 + 死信 + 对账    | 异步链路必备三件套，防止消息重复与数据漂移                                  |

### 1.7 同步调用 / 消息队列异步调用的场景选择

**判定维度**：是否需要即时结果、耗时量级、一致性要求、失败影响面、峰值波动。

| 场景                               | 方式                         | 理由                                       |
| -------------------------------- | -------------------------- | ---------------------------------------- |
| 权限判定、元数据 CRUD、检索查询、取影像签名 URL     | **同步** REST                | 毫秒级，调用方必须拿到结果才能继续；强一致；失败需即时反馈用户          |
| OCR 识别、批量缩略图派生、实体预标注、索引构建、专题导出打包 | **异步** MQ                  | 秒 ~ 分钟级长任务，允许最终一致；削峰填谷、可并行、失败可重试；同步会占满连接 |
| 领域状态变更广播、审计留痕、对外系统数据推送           | **异步** 事件                  | 生产者不感知消费者；新增订阅者不改上游                      |
| 跨服务长流程（上传 → 识别 → 标注 → 审核）        | **Saga 编排**（同步校验 + 异步命令混合） | 无本地事务兜底，需显式状态机与补偿；关键校验同步，耗时步骤异步          |

> **审计日志特别说明**：C4 是硬约束，既不能同步阻塞主链路，也不能丢。采用**本地消息表（事务性发件箱）**，让业务数据与事件同库事务落盘，再异步投递到审计服务，配秒级对账兜底。

> **反直觉提醒**：MQ 解决的是削峰与解耦，**不降低单请求延迟**，反而多一跳；没有真实异步刚需时不应引入。本平台引入依据：OCR / 预标注 / 索引 / 导出均为真实长任务，且有多订阅者（审计、索引、对外推送）。

### 1.8 编排方式取舍与失败兜底

|       | 编排式 Saga ✅ 推荐      | 协同式事件链         |
| ----- | ------------------ | -------------- |
| 状态可见性 | 状态机集中，流程进度可查       | 状态分散在各服务，隐式闭环  |
| 补偿    | 补偿路径明确             | 补偿分散，易漏        |
| 适用    | 12 个服务、需人工审核介入的长流程 | 步骤少、链路稳定的简单事件流 |

**失败路径兜底**

| 故障             | 表现      | 兜底                                    |
| -------------- | ------- | ------------------------------------- |
| OCR 引擎全挂       | 识别作业堆积  | 作业进死信队列，古籍状态回退 `WAIT_OCR`；著录与开放浏览不受影响 |
| MQ 不可用         | 事件无法投递  | outbox 堆积、主链路照常，恢复后补投；不得因日志写失败阻塞业务    |
| 检索引擎挂          | 全文检索不可用 | 检索编排降级为关系库按题名 / 分类的有限查询，并显式提示用户       |
| 对象存储写入成功但元数据未落 | 孤儿对象    | 校验和 + 定时对账任务回收或补登记（ADR-005）           |

---

## 2. 数据层概念与逻辑模型设计（问题 2）

> **类型说明**：以下使用通用 SQL 类型示意（MySQL 8.0 风格）。若选 PostgreSQL，`JSON → JSONB`、`DATETIME → TIMESTAMPTZ`、前缀索引写法等差异**需以官方文档核实**。

### 2.1 E-R 图

```mermaid
erDiagram
  RESOURCE_TYPE ||--o{ ANCIENT_BOOK : "分类"
  SYS_USER ||--o{ USER_PERMISSION : "被授权"
  SYS_USER ||--o{ OPERATION_LOG : "产生"
  SYS_USER ||--o{ ANNOTATION : "标注或审核"
  SYS_USER ||--o{ COMPILATION : "创建"
  ANCIENT_BOOK ||--o{ IMAGE_FILE : "包含影像"
  ANCIENT_BOOK ||--o{ OCR_TEXT : "产生文本"
  ANCIENT_BOOK ||--o{ ANNOTATION : "被标注"
  ANCIENT_BOOK ||--o{ USER_PERMISSION : "资源级授权"
  ANCIENT_BOOK ||--o{ COMPILATION_ITEM : "被汇编"
  IMAGE_FILE ||--o{ OCR_TEXT : "识别来源"
  OCR_TEXT ||--o{ ANNOTATION : "标注载体"
  ENTITY_DICT ||--o{ ANNOTATION : "规范指向"
  COMPILATION ||--o{ COMPILATION_ITEM : "包含"
```

> RBAC 基础表（`sys_role` / `sys_user_role` / `sys_permission` / `sys_role_permission`）为保持图面清晰未画出，完整清单见 2.2 与 2.4。

### 2.2 实体 - 属性 - 关系清单

| 实体                                       | 核心属性                                                                                                                            | 主键                    | 外键                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------- |
| `resource_type` 资源类型字典                   | type_code, type_name, metadata_template(JSON), enabled                                                                          | type_code             | —                                                                    |
| `ancient_book` 古籍主表                      | book_no, title, alt_title, dynasty, author, resource_type, access_level, status, metadata_ext, version                          | book_id               | category_id, resource_type, cataloger_id                             |
| `image_file` 影像文件表                       | bucket, object_key, checksum_sha256, mime, size_bytes, width / height, page_no, seq_no, thumbnail_key                           | image_id              | book_id, created_by                                                  |
| `ocr_text` OCR 文本表                       | engine_code, engine_version, **content_uri**（大文本指针）, layout_uri, char_count, avg_confidence, status, version                    | ocr_id                | book_id, image_id                                                    |
| `entity_dict` 规范实体词典                     | entity_type, canonical_name, aliases(JSON), source_ref                                                                          | entity_id             | —                                                                    |
| `annotation` 标注记录表                       | entity_type, entity_text, start / end_offset, bbox, source, confidence, status, version                                         | annotation_id         | book_id, ocr_id, image_id, norm_entity_id, annotator_id, reviewer_id |
| `sys_user` 用户                            | username, password_hash, real_name, org, max_access_level, status                                                               | user_id               | —                                                                    |
| `sys_role` / `sys_user_role`             | role_code, default_access_level / (user_id, role_id)                                                                            | role_id / 联合主键        | user_id, role_id                                                     |
| `sys_permission` / `sys_role_permission` | perm_code, resource, action / (role_id, perm_id)                                                                                | perm_id / 联合主键        | role_id, perm_id                                                     |
| **`user_permission` 用户权限表**              | access_level, can_download, can_export, effect, expire_at                                                                       | grant_id              | user_id, book_id(NULL), granted_by                                   |
| `operation_log` 操作日志表                    | operator_id, operator_role_snapshot, action, target_type, target_id, changed_fields, before / after_json, trace_id, occurred_at | log_id                | operator_id                                                          |
| `compilation` / `compilation_item`       | name, filter_criteria, status, export_uri / seq_no                                                                              | compilation_id / 联合主键 | creator_id, book_id                                                  |
| `outbox_event` 本地消息表                     | aggregate_id, event_type, payload, published_at                                                                                 | event_id              | —                                                                    |


**关系与基数**

| 关系 | 基数 | 说明 |
|---|---|---|
| resource_type → ancient_book | 1 : N | 新增地方志 / 族谱只插字典行，不改表结构 |
| ancient_book → image_file | 1 : N | 一部古籍多页影像；影像只存指针 |
| image_file → ocr_text | 1 : N | 同页可有多引擎 / 多版本识别结果 |
| ancient_book → ocr_text / annotation | 1 : N | 业务维度反查，避免层层 JOIN |
| ocr_text → annotation | 1 : N | 标注挂具体文本版本，OCR 重跑不丢历史标注 |
| entity_dict → annotation | 1 : N | 同人异名归一，消除重复存储 |
| sys_user ⇄ sys_role | M : N | 经 `sys_user_role` 关联，符合 3NF |
| sys_user → user_permission → ancient_book | 1 : N / N : 1 | 逐条资源级授权（涉密放行 / 临时授权） |
| sys_user → operation_log | 1 : N | 谁、何时、改了哪条 |
| compilation ⇄ ancient_book | M : N | 经 `compilation_item` 关联 |

### 2.3 核心数据表设计

> `NN` = NOT NULL；`PK` = 主键；`UK` = 唯一约束；`FK` = 外键。

#### ① `ancient_book` 古籍主表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| book_id | BIGINT | **PK**, NN | 雪花 ID / UUID，不用自增 |
| book_no | VARCHAR(64) | **UK**, NN | 业务唯一号 |
| title | VARCHAR(512) | NN | 题名 |
| alt_title | VARCHAR(256) | NULL | 别名 |
| dynasty | VARCHAR(64) | NULL | 朝代 |
| author | VARCHAR(256) | NULL | 著者 |
| category_id | BIGINT | FK, NULL | 分类字典 |
| resource_type | VARCHAR(32) | FK, NN | 古籍 / 地方志 / 族谱 |
| access_level | VARCHAR(16) | NN | `OPEN` / `CAMPUS` / `RESTRICTED`，**唯一权威密级** |
| status | VARCHAR(24) | NN | DRAFT / WAIT_OCR / REVIEWING / PUBLISHED |
| cataloger_id | BIGINT | FK, NN | 著录人 |
| metadata_ext | JSON | NULL | 差异化著录字段，由元数据模板校验 |
| version | INT | NN, DEFAULT 1 | 乐观锁 |
| created_at | DATETIME | NN | 创建时间 |
| updated_at | DATETIME | NN | 更新时间 |

**索引**：`PK(book_id)`、`UNIQUE uk_book_no(book_no)`、`idx_filter(access_level, status, resource_type, created_at)` ← 访客「只查开放 + 已发布」的高频过滤、`idx_title(title, dynasty)`、`idx_cataloger(cataloger_id, updated_at)`。
题名全文检索交检索引擎，不在库内做 `%LIKE%`。

#### ② `image_file` 影像文件表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| image_id | BIGINT | **PK**, NN | |
| book_id | BIGINT | FK, NN | |
| bucket | VARCHAR(64) | NN, **联合 UK** | 对象存储桶 |
| object_key | VARCHAR(512) | NN, **联合 UK** | 对象存储指针 |
| checksum_sha256 | CHAR(64) | NN | 完整性校验 + 秒传去重 |
| mime | VARCHAR(64) | NN | |
| size_bytes | BIGINT | NN | |
| width / height | INT | NULL | 像素尺寸 |
| page_no / seq_no | INT | NN | 页号 / 显示顺序 |
| thumbnail_key | VARCHAR(512) | NULL | 派生缩略图指针 |
| created_by | BIGINT | FK, NN | |
| created_at | DATETIME | NN | |

**索引**：`PK`、`UNIQUE uk_object(bucket, object_key)`、`idx_img_book_seq(book_id, seq_no)`、`idx_img_hash(checksum_sha256)`。
**本表无任何 BLOB / LONGBLOB 字段**（见 2.6）。

#### ③ `ocr_text` OCR 文本表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| ocr_id | BIGINT | **PK**, NN | |
| book_id | BIGINT | FK, NN | |
| image_id | BIGINT | FK, NN | |
| engine_code | VARCHAR(64) | NN | 换引擎只换值，不改表 |
| engine_version | VARCHAR(64) | NULL | 具体值待核实 |
| **content_uri** | VARCHAR(512) | NN | **正文不入库**，指向文本对象 |
| layout_uri | VARCHAR(512) | NULL | 版面坐标文件 |
| char_count | INT | NN | |
| avg_confidence | DECIMAL(5,4) | NULL | |
| status | VARCHAR(24) | NN | |
| version | INT | NN | 多版本并存 |
| created_at | DATETIME | NN | |

**索引**：`PK`、`UNIQUE uk_ocr_ver(image_id, engine_code, version)` ← 防重复识别、`idx_ocr_book(book_id, status, created_at)`、`idx_ocr_engine(engine_code, status)`。
全文检索走检索引擎；索引文档**受控冗余**携带 `book_id + access_level + title`，由 `book.updated` 事件同步，密级变更额外走同步失效。

#### ④ `annotation` 标注记录表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| annotation_id | BIGINT | **PK**, NN | |
| book_id | BIGINT | FK, NN | 业务维度反查 |
| ocr_id | BIGINT | FK, NULL | 允许无 OCR 的人工著录标注 |
| image_id | BIGINT | FK, NULL | |
| entity_type | VARCHAR(24) | NN | PERSON / PLACE / TIME / OFFICE |
| entity_text | VARCHAR(256) | NN | 原文写法 |
| norm_entity_id | BIGINT | FK, NULL | 指向规范实体，消除同人异名冗余 |
| start_offset / end_offset | INT | NULL | 文本位置 |
| bbox | VARCHAR(128) | NULL | 影像坐标 |
| source | VARCHAR(16) | NN | MODEL 预标 / HUMAN 人工 |
| confidence | DECIMAL(5,4) | NULL | |
| annotator_id | BIGINT | FK, NULL | 标注人 |
| reviewer_id | BIGINT | FK, NULL | 审核人 |
| status | VARCHAR(24) | NN | PENDING / APPROVED / REJECTED |
| version | INT | NN | |
| created_at / updated_at | DATETIME | NN | |

**索引**：`PK`、`idx_anno_book_status(book_id, status)`、`idx_anno_entity(norm_entity_id, entity_type)` ← 按人物 / 地名检索、`idx_anno_offset(ocr_id, start_offset)`、`idx_anno_review(reviewer_id, status, updated_at)` ← 审核工作台。

#### ⑤ `user_permission` 用户权限表（资源级 ACL）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| grant_id | BIGINT | **PK**, NN | |
| user_id | BIGINT | FK, NN | |
| book_id | BIGINT | FK, NULL | NULL = 全库范围授权 |
| resource_type | VARCHAR(32) | NULL | 可按资源类型收敛 |
| access_level | VARCHAR(16) | NN | 本次授权可达密级上限 |
| can_download | BOOLEAN | NN, DEFAULT 0 | 访客恒为 0 |
| can_export | BOOLEAN | NN, DEFAULT 0 | 访客恒为 0 |
| effect | VARCHAR(8) | NN | ALLOW / DENY，DENY 优先 |
| granted_by | BIGINT | FK, NN | 授权行为本身也留痕 |
| granted_at | DATETIME | NN | |
| expire_at | DATETIME | NULL | 临时授权到期回收 |

**索引**：`PK`、`UNIQUE uk_grant(user_id, book_id, resource_type, access_level)`、`idx_grant_user(user_id, effect, expire_at)`、`idx_grant_book(book_id, effect)`。

> 角色默认权限由 `sys_role` + `sys_role_permission` 提供；本表只承载**逐条例外授权**（涉密文献放行、临时访问、到期回收）。
> **匿名访客不落用户表**，由网关内置 `ANONYMOUS` 策略限定：仅 `OPEN + PUBLISHED`，禁下载、禁导出、禁导出专题数据集。

#### ⑥ `operation_log` 操作日志表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| log_id | BIGINT | **PK**, NN | |
| operator_id | BIGINT | FK, NULL | NULL = 系统任务 / 匿名 |
| operator_role_snapshot | VARCHAR(64) | NULL | **留痕当时角色**，避免角色变更后无法还原 |
| operator_ip | VARCHAR(64) | NN | |
| request_id / trace_id | VARCHAR(64) | NN | 可溯源到一次请求 |
| action | VARCHAR(32) | NN | CREATE / UPDATE / DELETE / APPROVE / EXPORT / DOWNLOAD |
| target_type | VARCHAR(32) | NN | BOOK / IMAGE / OCR / ANNOTATION / USER |
| target_id | BIGINT | NN | 「改了哪条古籍记录」 |
| changed_fields | JSON | NULL | 变更字段清单 |
| before_json / after_json | JSON | NULL | 敏感字段脱敏后存储 |
| result | VARCHAR(16) | NN | SUCCESS / FAIL |
| occurred_at | DATETIME | NN, **分区键** | 「何时」 |

**索引**：`PK`、`idx_log_target(target_type, target_id, occurred_at)` ← 按古籍反查全部改动、`idx_log_operator(operator_id, occurred_at)` ← 按人查、`idx_log_action(action, occurred_at)`。
**约束**：只增不改（应用层 + 数据库账号权限双控），按 `occurred_at` 月分区、冷热分离。

### 2.4 辅助表

| 表 | 用途 |
|---|---|
| `sys_user` / `sys_role` / `sys_user_role` / `sys_permission` / `sys_role_permission` | 标准 RBAC 五表，承载角色默认权限 |
| `resource_type` + `metadata_ext` JSON | 新增地方志 / 族谱只注册字典行与元数据模板，不 ALTER TABLE、不改接口 |
| `category` 分类字典 | 支持树形分类（parent_id） |
| `entity_dict` 规范实体词典 | 同人异名、同地异称归一 |
| `compilation` / `compilation_item` | 专题定义与专题 - 古籍多对多关联 |
| `outbox_event` 本地消息表 | 事务性发件箱，保证审计与领域事件不丢 |

### 2.5 范式、受控冗余与索引设计说明

**范式（3NF）**
- 用户 / 角色 / 权限拆表，消除传递依赖，避免在每个用户行重复角色与权限信息。
- 标注引用 `entity_dict` 规范实体，消除同人异名的重复存储。
- 专题与古籍用关联表解多对多，避免把古籍列表塞进专题行。

**唯一允许的受控冗余**
- 派生副本（检索引擎索引文档、OCR 文本元数据、专题导出快照）携带 `access_level` 与 `title`。
- 目的：避免跨库 JOIN，并让**密级过滤前置到检索层**，防止在检索侧泄露未开放文献。
- 维护：`book.updated` 事件同步 + 密级变更同步失效双重机制；这是有明确同步责任的冗余，不是随意反范式。

**索引贴合检索需求**

| 检索需求 | 对应索引 / 手段 |
|---|---|
| 匿名访客高频查「开放 + 已发布」 | `idx_filter(access_level, status, resource_type, created_at)` 复合索引，最左前缀匹配 |
| 按人物 / 地名查标注 | `idx_anno_entity(norm_entity_id, entity_type)` |
| 留痕反查「某条古籍被谁改过」 | `idx_log_target(target_type, target_id, occurred_at)` |
| 全文检索 OCR 正文 | 交检索引擎（倒排索引），**不在关系库做 `%LIKE%` 全表扫描** |
| 影像去重 / 完整性 | `idx_img_hash(checksum_sha256)` + `uk_object(bucket, object_key)` |

纪律：不建重复索引与低区分度索引；限流阈值与容量结论须以压测基线为准，不作无依据数字断言。
主键统一雪花 ID / UUID，契约不暴露自增 ID、库专有类型或 offset 分页语义 → 支撑 C5「可更换数据库」。

**三级密级落地（C2）**

| 密级 | 可见范围 | 技术措施 |
|---|---|---|
| `OPEN` 开放 | 匿名访客 | 网关 `ANONYMOUS` 策略：`OPEN + PUBLISHED`，禁下载 / 导出 |
| `CAMPUS` 校内访问 | 认证用户（校内） | 令牌校验 + 仓储层密级谓词；下载按角色权限判定 |
| `RESTRICTED` 涉密管控 | 逐条授权人员 | `user_permission` 显式 ALLOW + 私有桶**短时效签名 URL** + 导出单独审批 + 强制留痕 + 水印 |

> 密级过滤统一在**仓储层注入谓词**，而非只在前端或网关裁剪 —— 只靠前端过滤会被直接调用服务契约绕过。

### 2.6 为什么古籍影像文件不直接存入数据库表

1. **体积与性能**：单页高清扫描常达数十 MB 量级，BLOB 会撑大行 / 页，挤占缓冲池，直接拖慢元数据著录、检索、审核等高频小事务；备份与恢复时间也随影像线性膨胀。
2. **访问模式不匹配**：影像是「一次写入、多次读取、不可变」的大对象，不需要事务、JOIN、行级锁 —— 数据库的 ACID 优势完全用不上，负担却全背上。
3. **扩展与成本**：对象存储可水平扩容、热 / 冷 / 归档分层、走 CDN 就近分发；缩略图与多格式派生件天然由影像服务处理，单位存储与备份成本远低于数据库。
4. **解耦（直接对应 C5）**：库里只存 `bucket + object_key + checksum_sha256`，换存储后端（校内 NAS / 私有对象存储 / S3 兼容服务）或换数据库互不影响；也便于多副本与异地容灾。
5. **权限与审计（对应 C2 / C4）**：涉密影像放私有桶，由权限服务签发短时效签名 URL，下载统一经网关并写 `operation_log`；避免直连数据库绕过鉴权。
6. **一致性代价可控**：跨存储无本地事务，用「先写对象 → 校验和校验 → 再写元数据 + outbox 事件」加定时对账 / 补偿任务保证最终一致，比把 BLOB 塞进库换来的「伪强一致」划算得多。

> 结论：`image_file` 是**影像的元数据与指针表**，不是影像容器；这正是 C1「三类数据分开存储」的落点。

---

## 3. 已知风险

| 风险 | 影响 | 待验证 / 缓解 |
|---|---|---|
| 涉密合规口径未确认 | 技术隔离措施可能不满足学校保密规定 | 需核实学校档案 / 保密管理办法；本文 ADR-008 仅为技术方案 |
| 古籍分词（繁体 / 异体 / 无标点） | 全文检索召回率低 | 需真实语料评测 + 自定义词典；检索服务不持有业务数据，便于重建索引 |
| 跨存储最终一致 | 影像已传但元数据未落、索引滞后 | 校验和 + 定时对账 + 补偿任务 |
| MQ 引入的运维成本 | 3-5 人团队可能接不住 | 按「中间件引入三问」复核；必要时先用本地消息表 + 轻量队列起步 |
| 派生副本密级同步延迟 | 短暂越权可见窗口 | 密级变更走同步失效 + 事件重建双重机制 |
| 未压测、未定义 SLO | 容量与限流阈值无依据 | 上线前补压测基线，再定阈值 |
| 模块化单体边界腐化 | 后期拆分成本上升 | 代码评审检查跨模块直连表、common 夹带业务逻辑 |

---

## 4. 附录：架构决策索引

完整 ADR 正文（场景 → 决策 → 理由 → 代价 → 状态）见 `project-engineering-file.md` §3，只增不删。

| 编号 | 决策摘要 |
|---|---|
| ADR-001 | 服务边界按「基础能力 / 业务 / 编排」三层划分 |
| ADR-002 | 逻辑服务化 + 物理模块化单体起步，不上微服务 |
| ADR-003 | Database per Service + Repository 端口抽象（支撑换库） |
| ADR-004 | OCR 引擎经适配器端口接入（支撑换引擎） |
| ADR-005 | 影像 / OCR 文本 / 结构化元数据三类分离存储 |
| ADR-006 | 同步 / 异步按「是否需即时结果 + 耗时量级」判定 |
| ADR-007 | 操作留痕用本地消息表异步可靠落库，只增不改 |
| ADR-008 | 三级密级 = 主表密级 + 仓储层强制谓词 + 资源级 ACL |
| ADR-009 | 资源类型字典表 + JSON 扩展属性，支撑新资源类型不改表 |
| ADR-010 | 主键统一雪花 ID / UUID，避免换库 / 分库冲突 |

---

## 5. 下次工程卡

```
📦 下次工程卡
- 本次已交付：SOA 服务边界清单 + 2 份接口契约 + 解耦与同步 / 异步判定
              + E-R 模型 + 六张核心表设计 + 影像不入库论证（本文件 v1.0）
- 下次回来做什么：进入 ③ 模块实现时，先按工程档案 §5 契约落地六张核心表，
                  并把契约 A/B 展开为正式 OpenAPI + AsyncAPI 文件
- 需带来的材料：project-engineering-file.md、确认后的技术栈与版本号、
                学校涉密管理规定、真实古籍语料样本
- 回访触发条件：峰值并发超过当前假设一个量级，或需新增资源类型 / 替换 OCR 引擎时，
                回来重跑 ADR-002 与 ADR-004 的决策矩阵
```

🔁 **评审回访**：代码落地 3-5 天后回来做一次设计对照评审，重点核查「跨模块直连表」与「密级谓词是否被绕过」。
📐 **方案迭代**：业务量翻倍或需新增地方志 / 族谱资源类型时，回来重跑服务拆分决策矩阵，确认当前选型是否仍适用。
