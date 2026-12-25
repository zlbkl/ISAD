/* ===========================================================
   入仓拆分.js · 把浏览器导出的「课堂数据-日期-课堂号.json」拆成文本文件
   -----------------------------------------------------------
   用法：node tools/入仓拆分.js <汇总JSON路径> [输出根目录]
   默认输出根目录：../data/课堂数据/
   输出目录名：<date>-<room>/，内含 7 个文件：
     meta.json / roster.csv / attendance.json / danmaku.json /
     questions.json / answers.json / stats.csv
   安全：只接受白名单文件名，拒绝路径分隔符，避免写入仓库外位置。
   =========================================================== */
"use strict";
var fs = require("fs");
var path = require("path");

var ALLOWED = ["meta.json", "roster.csv", "attendance.json", "danmaku.json",
               "questions.json", "answers.json", "stats.csv"];

function main() {
  var input = process.argv[2];
  if (!input) {
    console.error("用法：node tools/入仓拆分.js <汇总JSON路径> [输出根目录]");
    process.exit(1);
  }
  var outRoot = process.argv[3] || path.join(__dirname, "..", "data", "课堂数据");
  var obj = JSON.parse(fs.readFileSync(input, "utf8"));
  if (!obj || !obj.files || typeof obj.files !== "object") {
    throw new Error("汇总 JSON 缺少 files 字段");
  }
  var date = String(obj.date || "").replace(/[^\d-]/g, "");
  var room = String(obj.room || "").replace(/[^\w\u4e00-\u9fa5-]/g, "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !room) throw new Error("date / room 不合法");

  var dir = path.join(outRoot, date + "-" + room);
  fs.mkdirSync(dir, { recursive: true });
  var written = [];
  Object.keys(obj.files).forEach(function (name) {
    if (ALLOWED.indexOf(name) < 0) throw new Error("不允许的文件名：" + name);
    var target = path.join(dir, name);
    fs.writeFileSync(target, String(obj.files[name]), "utf8");
    written.push(name);
  });
  console.log("输出目录：" + dir);
  console.log("写入文件（" + written.length + "）：" + written.join(", "));
  console.log("下一步：git add " + path.relative(process.cwd(), dir) + " && git commit -m \"data(classflow): 归档 " + date + " 课堂过程化数据\"");
}
main();
