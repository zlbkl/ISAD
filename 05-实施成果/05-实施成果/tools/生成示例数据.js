/* ===========================================================
   生成示例数据.js · 造一份完全虚构、可复现的演示课堂数据
   -----------------------------------------------------------
   只用于本地演示与自动化测试，不连接云端、不读取真实选课名单；
   生成的学号 / 姓名均为虚构，归档时再次脱敏。
   用法：node tools/生成示例数据.js
   输出：tests/fixtures/示例课堂.json（供 入仓拆分.js 拆分入仓）
   =========================================================== */
"use strict";
var fs = require("fs");
var path = require("path");
var E = require("../classflow-enhance.js");

var date = "2026-12-11";
var room = "ISAD-DEMO";
var t = date + "T10:";
function at(s) { return t + s + ":00+08:00"; }

/* 虚构名单：故意包含 1 个专业空缺，用于验证「未填写」补齐 */
var roster = [
  { 序号: 1, 学号: "2026000101", 姓名: "演示甲", 专业: "档案学", 状态: "正常", 备注: "" },
  { 序号: 2, 学号: "2026000102", 姓名: "演示乙", 专业: "档案学", 状态: "迟到", 备注: "迟到 5 分钟" },
  { 序号: 3, 学号: "2026000103", 姓名: "演示丙", 专业: "未填写", 状态: "请假", 备注: "已提交请假条" },
  { 序号: 4, 学号: "2026000104", 姓名: "演示丁", 专业: "图书馆学", 状态: "正常", 备注: "" },
  { 序号: 5, 学号: "2026000105", 姓名: "演示戊", 专业: "信息资源管理", 状态: "正常", 备注: "" }
];
var questions = [
  {
    id: 301, stem: "需求跟踪矩阵（RTM）主要解决什么问题？",
    options: ["画系统边界", "把需求追溯到设计与测试用例", "估算项目成本", "描述数据表关系"],
    answer_index: 1, published: true, created_at: at("05")
  },
  {
    id: 302, stem: "下列哪项属于非功能需求？",
    options: ["导入名单", "发布随堂题", "500 行名单解析耗时 ≤ 1 秒", "查看答题统计"],
    answer_index: 2, published: true, created_at: at("20")
  }
];
var danmaku = [
  { id: 1, content: "老师，RTM 和用例图的区别是什么？", nickname: "演示甲", visible: true, created_at: at("06") },
  { id: 2, content: "这题我选 B", nickname: "演示乙", visible: true, created_at: at("07") },
  { id: 3, content: "教材 3.5 节有说明", nickname: "演示丁", visible: true, created_at: at("08") }
];
/* 故意留一条同人重复作答，验证统计按昵称去重 */
var answers = [
  { id: 1, question_id: 301, display_name: "演示甲", choice: 1, created_at: at("06") },
  { id: 2, question_id: 301, display_name: "演示乙", choice: 0, created_at: at("06") },
  { id: 3, question_id: 301, display_name: "演示乙", choice: 1, created_at: at("07") },
  { id: 4, question_id: 301, display_name: "演示丁", choice: 1, created_at: at("07") },
  { id: 5, question_id: 302, display_name: "演示甲", choice: 2, created_at: at("21") },
  { id: 6, question_id: 302, display_name: "演示丙", choice: 2, created_at: at("21") },
  { id: 7, question_id: 302, display_name: "演示戊", choice: 3, created_at: at("22") }
];
var statsList = questions.map(function (q) {
  return E.computeQuestionStats(q, answers.filter(function (a) { return a.question_id === q.id; }));
});

var archive = E.buildArchive({
  room: room, date: date, generatedAt: at("45"),
  roster: roster, danmaku: danmaku, questions: questions,
  answers: answers, statsList: statsList
});
var out = { path: archive.path, room: archive.room, date: archive.date, files: archive.files };
var target = path.join(__dirname, "..", "tests", "fixtures", "示例课堂.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out, null, 2), "utf8");
console.log("已生成：" + target);
console.log("包含文件：" + Object.keys(archive.files).join(", "));
console.log("统计概览：" + statsList.map(function (s) {
  return "#" + s.questionId + " 有效" + s.total + "份/去重" + s.duplicateCount + "份/正确率" + s.correctRate + "%";
}).join("；"));
