# 课堂数据入仓规范（字段字典）

> 路径：`05-实施成果/data/课堂数据/<YYYY-MM-DD>-<room>/`
> 当前示例：`2026-12-11-ISAD-DEMO/`（**全部为虚构演示数据，未使用任何真实选课名单，也未输入公共 AI 服务**）
> schema 版本：`isad-classflow-archive/v1`（写在每个目录的 `meta.json` 里）

## 1. 七个文件与字段口径

| 文件 | 格式 | 字段 | 口径说明 |
| --- | --- | --- | --- |
| `meta.json` | JSON | `schema, room, date, generatedAt, source, privacy, fields, note` | 数据字典与隐私声明；`generatedAt` 为 ISO 8601 |
| `roster.csv` | CSV（UTF-8 BOM） | `序号, 学号(脱敏), 姓名(假名), 专业, 状态, 备注` | 专业空统一写「未填写」；状态取 正常/请假/缺勤/迟到/早退/其他 |
| `attendance.json` | JSON 数组 | `seq, sid_masked, status, remark` | 由名单派生，一门课一份 |
| `danmaku.json` | JSON 数组 | `id, room, content, nickname(假名), visible, created_at` | 已按已见最大 id 去重；`visible=false` 表示教师隐藏 |
| `questions.json` | JSON 数组 | `id, stem, options[], answer_index, published, created_at` | `answer_index` **仅教师归档文件持有**，学生端云端列级 REVOKE 不变 |
| `answers.json` | JSON 数组 | `id, question_id, display_name(假名), choice, created_at` | `choice` 为 0–3 对应 A–D |
| `stats.csv` | CSV（UTF-8 BOM） | `题目ID, 题干, 选项, 选项内容, 人数, 占比(%), 正确率(%)` | 占比分母 = 有效作答数（同昵称去重后）；无答案索引写「未记录答案」 |

## 2. 生成与提交流程

```
浏览器教师面板「导出课堂数据」
   → 下载 课堂数据-<date>-<room>.json（含 files 映射）
   → node tools/入仓拆分.js <汇总JSON> data/课堂数据
   → 生成 <date>-<room>/ 下 7 个文件
   → git add data/课堂数据/<date>-<room>/
   → git commit -m "data(classflow): 归档 <date> 课堂过程化数据"
```

**提交频率**：名单 / 列映射变更当堂导出 `选课名单.json`；每题统计后更新 `stats.csv`；**每节课结束后 1 分钟内**打包一次 7 文件并 commit；不做秒级自动提交。

**冲突处理**：目录按「日期 + 课堂号」隔离；同一天同一课堂号再上一节课用 `-02` 后缀，**不覆盖历史**；git 冲突时保留双方文件各自加后缀，由教师课后合并，禁止强推；重名导出先比对 `meta.json.generatedAt`。

**隐私处理**：学号保留前 2 / 后 2 位、中间 `*`；姓名用 `S + sha256(room|date + "|" + 姓名) 前 8 位` 生成不可逆假名（同堂课可复现、跨堂课不可关联）；映射表只留教师本机、不入库；归档不含 PAT / 云端密钥；TC-18 自动校验完整学号与令牌特征串出现次数为 0。

## 3. 本地复现命令（已真实执行）

```
cd 05-实施成果
node tools/生成示例数据.js
node tools/入仓拆分.js tests/fixtures/示例课堂.json data/课堂数据
```

输出：`data/课堂数据/2026-12-11-ISAD-DEMO/` 下 7 个文件；示例题目 #301、#302 各 3 份有效作答，#301 去重 1 份，正确率均为 66.7%。
