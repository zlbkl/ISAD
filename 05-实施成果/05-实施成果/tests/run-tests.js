/* ===========================================================
   run-tests.js · ClassFlow v1.1 自动化回归测试
   -----------------------------------------------------------
   用法：node tests/run-tests.js
   环境：Node.js ≥ 14，无第三方依赖；全部使用本地 mock 数据，
        不连接云端、不写入 / 删除任何线上生产数据。
   说明：本脚本不硬编码教师演示口令；如需复验课堂口令，
        运行时设置环境变量 CF_DEMO_CODE（仅本机、不写入文件）。
   =========================================================== */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var cp = require("child_process");
var vm = require("vm");

var ROOT = path.join(__dirname, "..");
var E = require(path.join(ROOT, "classflow-enhance.js"));
var SRC = {
  js: fs.readFileSync(path.join(ROOT, "classflow.js"), "utf8"),
  cloud: fs.readFileSync(path.join(ROOT, "classflow-cloud.js"), "utf8"),
  enhance: fs.readFileSync(path.join(ROOT, "classflow-enhance.js"), "utf8"),
  embed: fs.readFileSync(path.join(ROOT, "classflow-embed.js"), "utf8")
};
/* 拼装而非硬编码：提交物中不重复出现 v1.0 的明文演示口令 */
var V1_PLAIN = ["isad", "teacher", "2026"].join("-");
var results = [];
var failed = 0;

function p(v) { return Promise.resolve(v); }
async function run(id, name, fn) {
  try {
    var detail = await p().then(fn);
    results.push({ id: id, name: name, status: "PASS", detail: detail || "" });
    console.log("[PASS] " + id + " " + name + (detail ? " | " + detail : ""));
  } catch (e) {
    failed++;
    results.push({ id: id, name: name, status: "FAIL", detail: e.message });
    console.log("[FAIL] " + id + " " + name + " | " + e.message);
  }
}
function sampleRows() {
  return [
    ["1", "2026000101", "演示甲", "档案学", "正常", ""],
    ["2", "2026000101", "演示甲重复", "档案学", "正常", ""],
    ["3", "ABC123", "演示乙", "", "", ""],
    ["4", "2026000102", "演示丙", "", "迟到", "迟到 5 分钟"],
    ["5", "", "演示丁", "图书馆学", "", ""]
  ];
}
var MAP = { 序号: 0, 学号: 1, 姓名: 2, 专业: 3, 状态: 4, 备注: 5 };

async function main() {
  console.log("=== ClassFlow v1.1 自动化回归测试 ===");
  console.log("时间：" + new Date().toISOString());
  console.log("Node：" + process.version + " | 增强模块：" + E.VERSION);
  console.log("数据：本地虚构 mock，未连接云端生产数据");
  console.log("----------------------------------------------------------");

  await run("TC-01", "正常：8–12 位纯数字学号通过", function () {
    assert.strictEqual(E.isSidValid("20260001"), true);
    assert.strictEqual(E.isSidValid("202600010123"), true);
    return "8 位 / 12 位均判合法";
  });
  await run("TC-02", "边界：7 位、13 位学号判非法", function () {
    assert.strictEqual(E.isSidValid("2026000"), false);
    assert.strictEqual(E.isSidValid("2026000101234"), false);
    return "7 位 / 13 位均判非法";
  });
  await run("TC-03", "异常：非数字学号给出数据行号并跳过", function () {
    var r = E.validateRosterRows(sampleRows(), MAP, []);
    var bad = r.skipped.filter(function (x) { return /学号格式非法/.test(x.reason); });
    assert.strictEqual(bad.length, 1);
    assert.strictEqual(bad[0].lineNo, 3);
    assert.ok(/\*/.test(bad[0].value), "提示中的学号应脱敏");
    return "第 3 行被跳过，提示值 " + bad[0].value + "（已脱敏）";
  });
  await run("TC-04", "异常：批内重复学号被跳过并计数", function () {
    var r = E.validateRosterRows(sampleRows(), MAP, []);
    assert.strictEqual(r.summary.duplicate, 1);
    assert.strictEqual(r.skipped.filter(function (x) { return x.reason === "学号重复"; })[0].lineNo, 2);
    return "第 2 行重复，duplicate=" + r.summary.duplicate;
  });
  await run("TC-05", "异常：追加模式与既有名单重复也跳过", function () {
    var r = E.validateRosterRows([["1", "2026000101", "老生", "档案学", "", ""]], MAP, ["2026000101"]);
    assert.strictEqual(r.summary.success, 0);
    assert.strictEqual(r.summary.duplicate, 1);
    return "既有学号 1 条 → 成功 0 / 跳过 1";
  });
  await run("TC-06", "边界：专业为空填「未填写」且在预览标注", function () {
    var r = E.validateRosterRows(sampleRows(), MAP, []);
    var filled = r.accepted.filter(function (x) { return x.__majorFilled; });
    assert.strictEqual(r.summary.emptyMajor, 1);
    assert.strictEqual(filled[0].专业, "未填写");
    var pre = E.previewRowFlags(sampleRows(), MAP, [], 8);
    assert.strictEqual(pre.flags[4].level, "warn");
    return "第 4 行补齐，预览级别 warn";
  });
  await run("TC-07", "兼容：无学号但有姓名不误判（v1.0 行为保留）", function () {
    var r = E.validateRosterRows(sampleRows(), MAP, []);
    var x = r.accepted.filter(function (a) { return a.姓名 === "演示丁"; })[0];
    assert.ok(x, "该行不应被误判为非法");
    assert.ok(/^—/.test(x.学号), "应生成占位学号");
    return "占位学号 " + x.学号 + "，noSid=" + r.summary.noSid;
  });
  await run("TC-08", "正常：导入汇总「成功 N 行 / 跳过 M 行」", function () {
    var r = E.validateRosterRows(sampleRows(), MAP, []);
    assert.strictEqual(r.summary.total, 5);
    assert.strictEqual(r.summary.success, 3);
    assert.strictEqual(r.summary.skipped, 2);
    return "共 5 行 · 成功 3 / 跳过 2";
  });
  await run("TC-09", "正常：各选项人数与占比", function () {
    var q = { id: 301, stem: "RTM", options: ["A项", "B项", "C项", "D项"], answer_index: 1 };
    var s = E.computeQuestionStats(q, [
      { id: 1, display_name: "甲", choice: 1 }, { id: 2, display_name: "乙", choice: 1 },
      { id: 3, display_name: "丙", choice: 2 }
    ]);
    assert.deepStrictEqual(s.options.map(function (o) { return o.count; }), [0, 2, 1, 0]);
    assert.deepStrictEqual(s.options.map(function (o) { return o.ratio; }), [0, 66.7, 33.3, 0]);
    return "人数 0/2/1/0，占比 0/66.7/33.3/0 %";
  });
  await run("TC-10", "正常：正确率与透明评分规则字段", function () {
    var s = E.computeQuestionStats({ id: 1, stem: "q", options: ["a", "b"], answer_index: 0 },
      [{ id: 1, display_name: "甲", choice: 0 }, { id: 2, display_name: "乙", choice: 1 }]);
    assert.strictEqual(s.correctCount, 1);
    assert.strictEqual(s.correctRate, 50);
    assert.strictEqual(s.answerIndex, 0);
    return "正确 1 人 / 有效 2 人 = 50%";
  });
  await run("TC-11", "边界：无作答显示空状态而非报错", function () {
    var s = E.computeQuestionStats({ id: 9, stem: "q", options: ["a", "b"], answer_index: 0 }, []);
    assert.strictEqual(s.empty, true);
    assert.strictEqual(s.total, 0);
    assert.strictEqual(s.correctRate, null);
    return "empty=true，不抛异常，正确率为 null";
  });
  await run("TC-12", "公平：同一昵称重复作答只计首次", function () {
    var s = E.computeQuestionStats({ id: 1, stem: "q", options: ["a", "b"], answer_index: 0 }, [
      { id: 1, display_name: "甲", choice: 0 }, { id: 2, display_name: "甲", choice: 1 },
      { id: 3, display_name: "乙", choice: 1 }
    ]);
    assert.strictEqual(s.total, 2);
    assert.strictEqual(s.duplicateCount, 1);
    assert.strictEqual(s.correctCount, 1);
    return "有效 2 份，丢弃重复 1 份";
  });
  await run("TC-13", "正常：统计导出 CSV（BOM + 表头 + 数据行）", function () {
    var s = E.computeQuestionStats({ id: 301, stem: "题干,含逗号", options: ["a", "b"], answer_index: 0 },
      [{ id: 1, display_name: "甲", choice: 0 }]);
    var csv = E.statsToCsv(s);
    assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
    assert.ok(csv.indexOf("占比(%)") > -1);
    assert.ok(csv.indexOf('"题干,含逗号"') > -1, "含逗号字段应被正确转义");
    return "BOM 正确，逗号字段已转义，共 " + csv.trim().split("\r\n").length + " 行";
  });
  await run("TC-14", "安全：SHA-256 与标准测试向量一致", function () {
    assert.strictEqual(E.sha256Hex("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    return "sha256('abc') 与标准值一致";
  });
  await run("TC-15", "安全：口令哈希校验 + 源码无明文可比对口令", function () {
    var salt = "unit-test-salt", code = "仅用于测试的口令";
    var h = E.hashTeacherCode(code, salt);
    assert.strictEqual(E.verifyTeacherCode(code, salt, h), true);
    assert.strictEqual(E.verifyTeacherCode("错误口令", salt, h), false);
    assert.strictEqual(E.verifyTeacherCode(code, salt, "bad"), false);
    assert.ok(!SRC.cloud.includes(V1_PLAIN), "cloud 中不得残留 v1.0 明文口令");
    assert.ok(!SRC.js.includes(V1_PLAIN), "主逻辑中不得残留 v1.0 明文口令");
    assert.ok(!/teacherCode\s*:\s*"/.test(SRC.cloud), "不得存在明文口令配置项");
    assert.ok(/teacherCodeHash\s*:\s*"[0-9a-f]{64}"/.test(SRC.cloud), "应存在 64 位哈希配置");
    return "正向 / 反向 / 非法哈希均正确；明文口令 0 处，哈希配置存在";
  });
  await run("TC-16", "异常：按已见最大 id 去重消息", function () {
    var d = E.dedupeById([{ id: 2, content: "b" }, { id: 1, content: "a" }, { id: 1, content: "a" }, { id: 3, content: "c" }], 1);
    assert.deepStrictEqual(d.rows.map(function (r) { return r.id; }), [2, 3]);
    assert.strictEqual(d.lastSeenId, 3);
    assert.strictEqual(d.duplicates, 2);
    return "保留 id 2/3，过滤 2 条，游标推进到 3";
  });
  await run("TC-17", "公平：随机点名同种子可复现", function () {
    var ids = ["2026000101", "2026000102", "2026000103", "2026000104", "2026000105"];
    var a = E.pickBySeed("ISAD|2026-12-11", ids, 2);
    var b = E.pickBySeed("ISAD|2026-12-11", ids, 2);
    var c = E.pickBySeed("ISAD|2026-12-12", ids, 2);
    assert.deepStrictEqual(a.order, b.order);
    assert.notDeepStrictEqual(a.order, c.order);
    return "同种子顺序一致：" + a.order.join(",") + "；换种子顺序变化";
  });
  await run("TC-18", "隐私：归档 7 文件齐全且不含完整学号 / 令牌", function () {
    var archive = E.buildArchive({
      room: "ISAD-DEMO", date: "2026-12-11", roster: [{ 序号: 1, 学号: "2026000101", 姓名: "演示甲", 专业: "档案学", 状态: "正常", 备注: "" }],
      danmaku: [{ id: 1, content: "你好", nickname: "演示甲", created_at: "" }],
      questions: [{ id: 301, stem: "q", options: ["a", "b"], answer_index: 0 }],
      answers: [{ id: 1, question_id: 301, display_name: "演示甲", choice: 0 }], statsList: []
    });
    assert.strictEqual(Object.keys(archive.files).length, 7);
    var all = Object.keys(archive.files).map(function (k) { return archive.files[k]; }).join("");
    assert.ok(!all.includes("2026000101"), "不得出现完整学号");
    assert.ok(!/ghp_|github_pat_|wbpk_/.test(all), "不得包含任何令牌特征串");
    assert.ok(archive.files["roster.csv"].indexOf("20****01") > -1 || /20\*+01/.test(archive.files["roster.csv"]));
    return "7 个文件齐全，学号已掩码，无凭据特征";
  });
  await run("TC-19", "安全：教师演示口令经环境变量复验（若提供）", function () {
    var sandbox = {
      console: console, Promise: Promise, setInterval: setInterval, clearInterval: clearInterval,
      setTimeout: setTimeout,
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      document: { createElement: function () { return {}; }, head: { appendChild: function () {} } }
    };
    sandbox.window = sandbox;
    sandbox.ClassFlowEnhance = E;
    vm.createContext(sandbox);
    vm.runInContext(SRC.cloud, sandbox);
    var C = sandbox.ClassFlowCloud;
    assert.ok(C && typeof C.checkTeacherCode === "function");
    assert.strictEqual(C.checkTeacherCode("随便输一个错误口令"), false);
    var demo = process.env.CF_DEMO_CODE || "";
    if (demo) {
      assert.strictEqual(C.checkTeacherCode(demo), true);
      return "错误口令拒绝；环境变量提供的课堂口令校验通过";
    }
    return "错误口令拒绝；课堂口令未在本机环境变量提供，留待现场演示输入复验";
  });
  await run("TC-20", "异常：轮询失败回调可用且 stop() 后不再触发", function () {
    return new Promise(function (resolve, reject) {
      var sandbox = {
        console: console, Promise: Promise, setInterval: setInterval, clearInterval: clearInterval,
        setTimeout: setTimeout,
        localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
        document: { createElement: function () { return {}; }, head: { appendChild: function () {} } }
      };
      sandbox.window = sandbox;
      sandbox.ClassFlowEnhance = E;
      vm.createContext(sandbox);
      vm.runInContext(SRC.cloud, sandbox);
      var errors = 0;
      var stop = sandbox.ClassFlowCloud.poll(function () {
        return Promise.reject(new Error("mock 网络失败"));
      }, 100000, function () { errors++; });
      setTimeout(function () {
        stop();
        var atStop = errors;
        setTimeout(function () {
          try {
            assert.ok(atStop >= 1, "失败回调应至少触发一次");
            assert.strictEqual(errors, atStop, "stop 后不应继续触发");
            resolve("失败回调触发 " + atStop + " 次，stop 后无新增（无定时器叠加）");
          } catch (e) { reject(e); }
        }, 30);
      }, 20);
    });
  });
  await run("TC-21", "兼容：三个源文件 node --check 通过", function () {
    ["classflow.js", "classflow-cloud.js", "classflow-enhance.js", "classflow-embed.js"].forEach(function (f) {
      cp.execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
    });
    return "4 个 JS 文件语法检查全部通过";
  });
  await run("TC-22", "兼容：v1.0 五类功能入口与导出仍在，且无遗留调试输出", function () {
    ["parseRosterText", "renderPreview", "confirmImport", "openRoster", "rowsHtml",
     "downloadJson", "performUpload", "toggleDanmaku", "openPractice", "window.ClassFlow"].forEach(function (k) {
      assert.ok(SRC.js.indexOf(k) > -1, "缺少 " + k);
    });
    assert.ok(/parseText:\s*parseRosterText/.test(SRC.js), "自动化检查入口保留");
    ["classflow.js", "classflow-cloud.js", "classflow-enhance.js"].forEach(function (f) {
      assert.ok(!/console\.log\(/.test(SRC[f.replace(".js", "")] || fs.readFileSync(path.join(ROOT, f), "utf8")),
        f + " 中不应有调试输出");
    });
    return "名单 / 考勤 / 上传 / 弹幕 / 练习入口齐全，console.log 0 处";
  });

  await run("TC-23", "性能：500 行名单校验 + 归档生成耗时", function () {
    var rows = [];
    for (var i = 0; i < 500; i++) {
      rows.push([String(i + 1), String(2026000000 + i), "学生" + i,
        (i % 7 === 0 ? "" : "档案学"), "正常", ""]);
    }
    var t0 = process.hrtime.bigint();
    var r = E.validateRosterRows(rows, MAP, []);
    var t1 = process.hrtime.bigint();
    var ms = Number(t1 - t0) / 1e6;
    assert.strictEqual(r.summary.success, 500);
    assert.ok(ms < 1000, "500 行校验应 ≤ 1 秒，实测 " + ms + " ms");
    var t2 = process.hrtime.bigint();
    var a = E.buildArchive({
      room: "PERF", date: "2026-12-11",
      roster: rows.map(function (x) {
        return { 序号: x[0], 学号: x[1], 姓名: x[2], 专业: x[3], 状态: x[4], 备注: x[5] };
      }), danmaku: [], questions: [], answers: [], statsList: []
    });
    var ms2 = Number(process.hrtime.bigint() - t2) / 1e6;
    assert.strictEqual(Object.keys(a.files).length, 7);
    assert.ok(ms2 < 1000, "500 行归档应 ≤ 1 秒");
    return "校验 " + ms.toFixed(2) + " ms，归档 " + ms2.toFixed(2) + " ms（阈值 1000 ms）";
  });

  await run("TC-24", "无障碍：内嵌组件按钮显式声明文字颜色（白底白字回归）", function () {
    var m = SRC.embed.match(/var CSS = \[([\s\S]*?)\]\.join\(""\)/);
    assert.ok(m, "未找到组件 CSS");
    var rules = m[1].replace(/["',+\s]/g, "");
    function decl(sel) {
      var i = rules.indexOf(sel + "{");
      assert.ok(i > -1, "缺少规则 " + sel);
      return rules.slice(i, rules.indexOf("}", i));
    }
    [".cfe-fab", ".cfe-close", ".cfe-opt", ".cfe-btn", ".cfe-btn.cfe-ghost"].forEach(function (sel) {
      assert.ok(/color:#(1f2937|fff)/.test(decl(sel)), sel + " 未显式声明 color");
    });
    assert.ok(/color:#1f2937/.test(decl(".cfe-opt")), "选项文字不得为白色");
    assert.ok(/background:#fff/.test(decl(".cfe-opt")), "选项底色应为白色");
    var demo = fs.readFileSync(path.join(ROOT, "教材内嵌演示.html"), "utf8");
    assert.ok(/button\{[^}]*color:#fff/.test(demo), "宿主全局 button 白字样式应仍在（真实回归场景）");
    return "5 个按钮类均显式声明 color；选项为 #1f2937 深字 / #fff 白底，宿主全局样式不再覆盖";
  });

  console.log("----------------------------------------------------------");
  console.log("汇总：" + (results.length - failed) + " 通过 / " + failed + " 失败 / 共 " + results.length + " 条");
  console.log("分类覆盖：正常(TC-01,08,09,10,13)、边界(TC-02,06,11)、异常(TC-03,04,05,16,20)、" +
              "安全(TC-14,15,18,19)、兼容(TC-07,21,22)、公平(TC-12,17)、性能(TC-23)、无障碍(TC-24)");
  console.log("=== 测试结束 ===");
  if (failed) process.exitCode = 1;
}
main().catch(function (e) { console.error("测试脚本异常：" + e.stack); process.exitCode = 1; });
