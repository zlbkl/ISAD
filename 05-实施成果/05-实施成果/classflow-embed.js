/* ===========================================================
   ClassFlow Embed · 数字教材内嵌随堂测组件 v1.0.1
   -----------------------------------------------------------
   目标：把互动能力嵌进 html教材/chNN.html 这样的章节页，
        做到「读到哪、练到哪、互动到哪」。
   兼容：不修改 app.js / classflow.js，不覆盖任何既有全局变量；
        只新增 window.ClassFlowEmbed，并复用 window.ClassFlowEnhance
        的纯逻辑（统计、脱敏、归档）。CSS 全部带 cfe- 前缀。
   通信：作答完成后向 document 派发 CustomEvent('classflow:answer')，
        classflow.js 或页面脚本可监听；不写任何云端生产数据。
   数据边界：题目与答卷均为页面本地 mock，仅用于演示与截图取证。
   =========================================================== */
(function () {
  "use strict";
  var VERSION = "1.0.1";
  var CSS_ID = "cfe-style-v1-0-1";

  /* 宿主教材页 / 演示页常有全局 button{color:#fff}（给蓝底按钮用的）。
     组件内每个按钮类必须显式声明 color，否则选项会变成「白底白字」看不见。
     v1.0.1 修复该缺陷，并由 TC-24 做静态回归检查。 */
  var CSS = [
    ".cfe-root{font-family:system-ui,-apple-system,'Microsoft YaHei',sans-serif;color:#1f2937}",
    ".cfe-fab{position:fixed;right:16px;bottom:92px;z-index:9000;min-height:44px;min-width:44px;",
    "padding:10px 16px;border:0;border-radius:22px;background:#1d4ed8;color:#fff;font-size:15px;",
    "cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.22)}",
    ".cfe-fab:focus-visible,.cfe-btn:focus-visible,.cfe-opt:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}",
    ".cfe-panel{position:fixed;right:16px;bottom:148px;z-index:9001;width:min(360px,calc(100vw - 24px));",
    "max-height:min(70vh,560px);overflow:auto;background:#fff;border:1px solid #d1d5db;border-radius:12px;",
    "box-shadow:0 10px 30px rgba(0,0,0,.2);padding:16px;box-sizing:border-box}",
    ".cfe-panel[hidden]{display:none}",
    ".cfe-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}",
    ".cfe-title{font-size:16px;font-weight:700}",
    ".cfe-close{min-height:40px;min-width:40px;border:1px solid #d1d5db;background:#f9fafb;",
    "color:#1f2937;border-radius:8px;cursor:pointer;font-size:18px}",
    ".cfe-sub{font-size:12px;color:#4b5563;line-height:1.6;margin:6px 0}",
    ".cfe-stem{font-size:15px;line-height:1.6;margin:10px 0;font-weight:600}",
    ".cfe-opt{display:block;width:100%;text-align:left;min-height:44px;margin:8px 0;padding:10px 12px;",
    "border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#1f2937;",
    "font-size:15px;font-weight:600;line-height:1.5;cursor:pointer;box-sizing:border-box}",
    ".cfe-opt:hover{background:#eff6ff}",
    ".cfe-opt[disabled]{opacity:.72;cursor:not-allowed}",
    ".cfe-opt.cfe-right{background:#dcfce7;border-color:#15803d}",
    ".cfe-opt.cfe-wrong{background:#fee2e2;border-color:#b91c1c}",
    ".cfe-btn{min-height:44px;padding:8px 14px;margin:6px 6px 0 0;border:0;border-radius:8px;",
    "background:#1d4ed8;color:#fff;font-size:14px;cursor:pointer}",
    ".cfe-btn.cfe-ghost{background:#f3f4f6;color:#1f2937;border:1px solid #d1d5db}",
    ".cfe-result{margin-top:10px;padding:10px;border-radius:8px;background:#f8fafc;font-size:13px;line-height:1.6}",
    ".cfe-tag{display:inline-block;padding:2px 8px;border-radius:10px;background:#dbeafe;color:#1e40af;font-size:12px}",
    "@media(max-width:400px){.cfe-fab{right:12px;bottom:80px}.cfe-panel{right:12px;bottom:136px}}"
  ].join("");

  function ensureStyle() {
    if (document.getElementById(CSS_ID)) return;
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function emit(name, detail) {
    /* 与教材页 / classflow.js 的通信方式：标准 DOM 自定义事件，松耦合 */
    var ev;
    try { ev = new CustomEvent(name, { detail: detail, bubbles: true }); }
    catch (e) { ev = document.createEvent("CustomEvent"); ev.initCustomEvent(name, true, false, detail); }
    document.dispatchEvent(ev);
  }
  function download(filename, text) {
    try {
      var blob = new Blob([text], { type: "application/json;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) { return false; }
  }

  /* opts: {chapter, room, question:{id,stem,options,answer_index,explanation}, mountTo} */
  function mount(opts) {
    var o = opts || {};
    var E = window.ClassFlowEnhance || null;
    var q = o.question || {
      id: 301,
      stem: "在需求分析阶段，用来把「需求编号 → 设计 → 实现 → 测试用例」串起来的是？",
      options: ["用例图", "需求跟踪矩阵（RTM）", "甘特图", "ER 图"],
      answer_index: 1,
      explanation: "教材第 3 章 3.5 节：需求跟踪矩阵让每条需求一路可追溯到测试用例。"
    };
    var chapter = o.chapter || "第 3 章 系统需求分析";
    var room = o.room || "ISAD-DEMO";
    var answers = [], answered = false;
    ensureStyle();

    var root = document.createElement("div");
    root.className = "cfe-root";
    root.innerHTML =
      '<button type="button" class="cfe-fab" id="cfeFab" aria-label="打开本章随堂测">随堂测</button>' +
      '<section class="cfe-panel" id="cfePanel" hidden aria-label="章节随堂测面板">' +
        '<div class="cfe-head"><span class="cfe-title">随堂测 · ' + esc(chapter) + '</span>' +
        '<button type="button" class="cfe-close" id="cfeClose" aria-label="关闭随堂测">×</button></div>' +
        '<p class="cfe-sub"><span class="cfe-tag">本地演示</span> 题目与答卷只留在本页内存，不写云端生产数据；答案与统计规则公开透明。</p>' +
        '<div class="cfe-stem" id="cfeStem">' + esc(q.stem) + '</div>' +
        '<div id="cfeOpts">' + (q.options || []).map(function (t, i) {
          return '<button type="button" class="cfe-opt" data-cfe-choice="' + i + '">' +
            "ABCD"[i] + ". " + esc(t) + "</button>";
        }).join("") + "</div>" +
        '<div class="cfe-result" id="cfeResult">请选择答案。每题只有一次提交机会。</div>' +
        '<button type="button" class="cfe-btn cfe-ghost" id="cfeExport">导出本节过程化数据</button>' +
        '<p class="cfe-sub">导出的 JSON 可用 tools/入仓拆分.js 拆成文本文件提交仓库；学号 / 姓名在归档时脱敏。</p>' +
      "</section>";
    (o.mountTo || document.body).appendChild(root);

    var fab = root.querySelector("#cfeFab");
    var panel = root.querySelector("#cfePanel");
    var result = root.querySelector("#cfeResult");
    function toggle(open) {
      panel.hidden = !open;
      if (open) root.querySelector("#cfeClose").focus();
      else fab.focus();
    }
    fab.addEventListener("click", function () { toggle(panel.hidden); });
    root.querySelector("#cfeClose").addEventListener("click", function () { toggle(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !panel.hidden) toggle(false);
    });

    root.querySelector("#cfeOpts").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-cfe-choice]") : null;
      if (!b) return;
      if (answered) { result.textContent = "本题已作答，为保证机会均等不可重复提交。"; return; }
      var choice = parseInt(b.getAttribute("data-cfe-choice"), 10);
      var right = choice === q.answer_index;
      answered = true;
      var rec = {
        id: 1, question_id: q.id, display_name: "演示同学", choice: choice,
        created_at: new Date().toISOString()
      };
      answers.push(rec);
      Array.prototype.forEach.call(root.querySelectorAll(".cfe-opt"), function (x, i) {
        x.disabled = true;
        if (i === q.answer_index) x.classList.add("cfe-right");
        else if (i === choice) x.classList.add("cfe-wrong");
      });
      result.innerHTML = "<b>" + (right ? "回答正确" : "回答错误") + "</b> · 正确答案 " +
        "ABCD"[q.answer_index] + "<br>" + esc(q.explanation || "") +
        "<br>评分规则：每题一次提交，按昵称去重，规则与教师端统计一致。";
      emit("classflow:answer", {
        chapter: chapter, room: room, questionId: q.id, choice: choice,
        correct: right, at: rec.created_at, source: "ClassFlowEmbed"
      });
    });

    root.querySelector("#cfeExport").addEventListener("click", function () {
      if (!E) { result.textContent = "增强模块未加载，无法导出。请先引入 classflow-enhance.js。"; return; }
      var stats = E.computeQuestionStats(q, answers);
      var archive = E.buildArchive({
        room: room, date: new Date().toISOString().slice(0, 10),
        generatedAt: new Date().toISOString(),
        roster: [], danmaku: [],
        questions: [q], answers: answers, statsList: [stats]
      });
      var out = { path: archive.path, room: archive.room, date: archive.date, files: archive.files };
      var name = "课堂数据-" + archive.date + "-" + archive.room + ".json";
      result.innerHTML = download(name, JSON.stringify(out, null, 2))
        ? "已导出 <code>" + esc(name) + "</code>（有效作答 " + stats.total + " 份，全部脱敏）。"
        : "导出失败，请检查浏览器下载权限。";
      emit("classflow:archive", { files: Object.keys(archive.files), source: "ClassFlowEmbed" });
    });

    return {
      version: VERSION,
      open: function () { toggle(true); },
      close: function () { toggle(false); },
      getAnswers: function () { return answers.slice(); }
    };
  }

  window.ClassFlowEmbed = { version: VERSION, mount: mount };
})();
