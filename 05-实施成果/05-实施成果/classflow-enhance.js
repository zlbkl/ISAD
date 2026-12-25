/* ===========================================================
   ClassFlow Enhance · 期末优化共用逻辑层 v1.1
   -----------------------------------------------------------
   作用：把「名单校验 / 答题统计 / 教师口令哈希 / 消息去重 /
        可复现随机点名 / 课堂数据归档」做成不依赖 DOM 的纯函数。
   用法：浏览器 <script src="classflow-enhance.js"></script> 先于
        classflow.js 加载，得到 window.ClassFlowEnhance；
        Node 里可直接 require('./classflow-enhance.js') 做自动化测试。
   约束：本模块不访问任何云端生产数据，不保存任何凭据明文，
        输出的归档数据中学号与姓名一律脱敏。
   =========================================================== */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ClassFlowEnhance = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  var VERSION = "1.1.0";
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var LETTERS = "ABCDEFGH";

  function trim(v) { return String(v == null ? "" : v).trim(); }
  function num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? (d || 0) : n; }
  function padRatio(n, total) { return total ? Math.round(n * 1000 / total) / 10 : 0; }

  /* ---------------- 一、通用工具：SHA-256 / 脱敏 ---------------- */
  /* 纯 JS 同步 SHA-256：浏览器 file:// 下 crypto.subtle 不可用，
     Node 与浏览器行为一致，便于用自动化脚本核验。 */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function utf8Bytes(str) {
    var out = [], i, c, c2, cp;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        c2 = str.charCodeAt(++i);
        cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256Hex(text) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
             0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var bytes = utf8Bytes(String(text == null ? "" : text));
    var bitLen = bytes.length * 8, i, j, w, a, b, c, d, e, f, g, h;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (i = 7; i >= 0; i--) bytes.push(Math.floor(bitLen / Math.pow(2, i * 8)) & 255);
    w = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (i = 0; i < 16; i++) {
        j = off + i * 4;
        w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
      }
      for (i = 16; i < 64; i++) {
        var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      a = H[0]; b = H[1]; c = H[2]; d = H[3]; e = H[4]; f = H[5]; g = H[6]; h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(function (x) { return ("00000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }
  /* 学号脱敏：保留前 2 与后 2 位，中间以 * 代替；短学号仅留后 2 位 */
  function maskSid(sid) {
    var s = trim(sid);
    if (s.length <= 4) return "**" + s.slice(-2);
    return s.slice(0, 2) + "*".repeat(Math.max(2, s.length - 4)) + s.slice(-2);
  }
  /* 姓名假名化：不可逆、同课可复现，映射表只留在教师本机，不入库 */
  function pseudonym(name, salt) {
    return "S" + sha256Hex(String(salt || "isad") + "|" + trim(name)).slice(0, 8);
  }

  /* ---------------- 二、A1 名单导入健壮性 ---------------- */
  /* 学号口径：8–12 位纯数字；空学号不判非法（v1.0 允许「只有姓名」的行） */
  function isSidValid(sid) { return /^\d{8,12}$/.test(trim(sid)); }

  /* rows: 原始二维数组；mapping: {"学号":列下标,...}；existingSids: 已入库学号数组
     返回 {accepted, skipped, warnings, summary}
     lineNo 口径：数据行序号（从 1 起）；含表头时对应表格第 lineNo+1 行。 */
  function validateRosterRows(rows, mapping, existingSids) {
    var m = mapping || {}, existing = {}, seen = {};
    (existingSids || []).forEach(function (s) { if (trim(s)) existing[trim(s)] = true; });
    var accepted = [], skipped = [], warnings = [];
    var summary = { total: 0, success: 0, skipped: 0, duplicate: 0, invalidSid: 0, emptyMajor: 0, noSid: 0 };
    (rows || []).forEach(function (row, i) {
      var lineNo = i + 1;
      summary.total++;
      var sid = m.学号 !== undefined ? trim(row[m.学号]) : "";
      var name = m.姓名 !== undefined ? trim(row[m.姓名]) : "";
      var no = m.序号 !== undefined ? trim(row[m.序号]) : "";
      var major = m.专业 !== undefined ? trim(row[m.专业]) : "";
      var rawStatus = m.状态 !== undefined ? trim(row[m.状态]) : "";
      var remark = m.备注 !== undefined ? trim(row[m.备注]) : "";
      if (!sid && !name) {
        summary.skipped++;
        skipped.push({ lineNo: lineNo, reason: "空行（学号与姓名均为空）", value: "" });
        return;
      }
      if (sid && !isSidValid(sid)) {
        summary.skipped++; summary.invalidSid++;
        skipped.push({ lineNo: lineNo, reason: "学号格式非法（须 8–12 位数字）", value: maskSid(sid) });
        return;
      }
      if (sid && (seen[sid] || existing[sid])) {
        summary.skipped++; summary.duplicate++;
        skipped.push({ lineNo: lineNo, reason: "学号重复", value: maskSid(sid) });
        return;
      }
      if (!sid) {
        summary.noSid++;
        warnings.push({ lineNo: lineNo, reason: "无学号，按 v1.0 规则生成占位学号", value: "" });
      }
      var majorFilled = false;
      if (!major) {
        major = "未填写"; majorFilled = true;
        summary.emptyMajor++;
        warnings.push({ lineNo: lineNo, reason: "专业为空，已填「未填写」", value: "" });
      }
      var finalSid = sid || ("—" + lineNo);
      if (sid) seen[sid] = true;
      accepted.push({
        序号: no, 学号: finalSid, 姓名: name || "（未填）", 专业: major,
        状态: STATUS.indexOf(rawStatus) > -1 ? rawStatus : "正常", 备注: remark,
        __lineNo: lineNo, __majorFilled: majorFilled, __hasSid: !!sid
      });
      summary.success++;
    });
    return { accepted: accepted, skipped: skipped, warnings: warnings, summary: summary };
  }

  /* 预览高亮：返回每条数据行的级别与提示文字，供 renderPreview 使用 */
  function previewRowFlags(rows, mapping, existingSids, maxRows) {
    var r = validateRosterRows(rows, mapping, existingSids);
    var flags = {}, i;
    for (i = 0; i < rows.length; i++) flags[i + 1] = { level: "ok", messages: [] };
    r.skipped.forEach(function (x) { if (flags[x.lineNo]) { flags[x.lineNo].level = "error"; flags[x.lineNo].messages.push(x.reason + (x.value ? "：" + x.value : "")); } });
    r.warnings.forEach(function (x) {
      if (flags[x.lineNo]) {
        if (flags[x.lineNo].level !== "error") flags[x.lineNo].level = "warn";
        flags[x.lineNo].messages.push(x.reason);
      }
    });
    return { flags: flags, summary: r.summary, skipped: r.skipped, warnings: r.warnings };
  }

  /* ---------------- 三、A4 答题统计与公平性 ---------------- */
  /* 公平口径：同一 display_name 对同一题的多次作答只计首次（按 id 升序），
     重复次数单独列出，避免刷答案拉高样本量。 */
  function computeQuestionStats(question, answers) {
    var q = question || {}, opts = q.options || [];
    var answerIndex = (typeof q.answer_index === "number" && q.answer_index >= 0) ? q.answer_index : -1;
    var seen = {}, valid = [], duplicateCount = 0;
    (answers || []).slice().sort(function (a, b) { return num(a && a.id, 0) - num(b && b.id, 0); })
      .forEach(function (a) {
        var key = trim(a && a.display_name) || "匿名";
        if (seen[key]) { duplicateCount++; return; }
        seen[key] = true; valid.push(a);
      });
    var counts = opts.map(function () { return 0; });
    valid.forEach(function (a) {
      var c = num(a && a.choice, -1);
      if (c >= 0 && c < counts.length) counts[c]++;
    });
    var total = valid.length;
    var correctCount = answerIndex >= 0 && answerIndex < counts.length ? counts[answerIndex] : null;
    return {
      questionId: q.id == null ? "" : q.id,
      stem: q.stem || "",
      total: total,
      duplicateCount: duplicateCount,
      options: opts.map(function (label, i) {
        return { key: LETTERS[i] || String(i + 1), label: label, count: counts[i], ratio: padRatio(counts[i], total) };
      }),
      answerIndex: answerIndex,
      correctCount: correctCount,
      correctRate: (correctCount == null || !total) ? null : padRatio(correctCount, total),
      empty: total === 0
    };
  }

  function csvEscape(v) {
    var s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /* 导出 CSV（含 UTF-8 BOM，Excel 直接打开不乱码） */
  function statsToCsv(stats) {
    var s = stats || {}, rows = [];
    rows.push(["题目ID", "题干", "选项", "选项内容", "人数", "占比(%)", "是否为正确答案", "有效作答数", "去重丢弃数", "正确率(%)"]);
    (s.options || []).forEach(function (o, i) {
      rows.push([s.questionId, s.stem, o.key, o.label, o.count, o.ratio,
        (s.answerIndex === i) ? "是" : "否", s.total, s.duplicateCount,
        (s.correctRate == null ? "未记录答案" : s.correctRate)]);
    });
    return "\ufeff" + rows.map(function (r) { return r.map(csvEscape).join(","); }).join("\r\n") + "\r\n";
  }

  /* ---------------- 四、A3 教师口令哈希 ---------------- */
  /* 说明：哈希只解决「源码里能直接读到口令」，不解决服务端鉴权，
     详见 04-详细设计.md 的威胁模型与残余风险。 */
  function hashTeacherCode(code, salt) { return sha256Hex(String(salt) + "|" + trim(code)); }
  function verifyTeacherCode(code, salt, expectedHash) {
    var got = hashTeacherCode(code, salt);
    var want = trim(expectedHash).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want)) return false;
    var diff = 0, i;
    for (i = 0; i < 64; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
    return diff === 0;
  }

  /* ---------------- 五、A2 云端互动可靠性 ---------------- */
  /* 以已见最大 id 去重：只接受 id 严格大于 lastSeenId 的行 */
  function dedupeById(rows, lastSeenId) {
    var max = num(lastSeenId, 0), out = [], duplicates = 0;
    (rows || []).slice().sort(function (a, b) { return num(a && a.id, 0) - num(b && b.id, 0); })
      .forEach(function (r) {
        var id = num(r && r.id, 0);
        if (id <= max) { duplicates++; return; }
        out.push(r); max = id;
      });
    return { rows: out, lastSeenId: max, duplicates: duplicates };
  }

  /* ---------------- 六、可复现随机点名 ---------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /* 同一 seed + 同一名单 ⇒ 同一顺序，可当堂复算、可申诉核查 */
  function pickBySeed(seed, ids, count) {
    var rnd = mulberry32(parseInt(sha256Hex(String(seed)).slice(0, 8), 16) >>> 0);
    var order = (ids || []).slice();
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    return {
      seed: String(seed),
      algorithm: "mulberry32(sha256(seed)前8位)",
      order: order,
      picked: order.slice(0, Math.max(1, num(count, 1)))
    };
  }

  /* ---------------- 七、过程化课堂数据入仓 ---------------- */
  /* 全部输出为文本（JSON / CSV），学号与姓名脱敏；不含任何令牌或密钥。 */
  function buildArchive(payload) {
    var p = payload || {};
    var room = trim(p.room) || "ISAD";
    var date = trim(p.date) || "1970-01-01";
    var salt = room + "|" + date;
    var files = {};
    files["meta.json"] = JSON.stringify({
      schema: "isad-classflow-archive/v1",
      room: room,
      date: date,
      generatedAt: trim(p.generatedAt) || new Date().toISOString(),
      source: "ClassFlow 教师端导出（本地 mock / 测试课堂号）",
      privacy: "学号保留前2后2位并掩码；姓名替换为不可逆假名 S+8位哈希；映射表不入库",
      fields: {
        roster: ["序号", "学号(脱敏)", "姓名(假名)", "专业", "状态", "备注"],
        danmaku: ["id", "room", "content", "nickname(假名)", "visible", "created_at"],
        questions: ["id", "stem", "options", "answer_index(仅教师归档)", "published", "created_at"],
        answers: ["id", "question_id", "display_name(假名)", "choice", "created_at"],
        stats: ["题目ID", "题干", "选项", "人数", "占比(%)", "正确率(%)"]
      },
      note: "answer_index 只存在于教师端归档文件；云端 cf_answers 的学生端列级 REVOKE 保持不变"
    }, null, 2) + "\n";

    var rosterRows = [["序号", "学号(脱敏)", "姓名(假名)", "专业", "状态", "备注"]];
    (p.roster || []).forEach(function (s, i) {
      rosterRows.push([s.序号 || (i + 1), maskSid(s.学号), pseudonym(s.姓名, salt),
        s.专业 || "未填写", s.状态 || "正常", s.备注 || ""]);
    });
    files["roster.csv"] = "\ufeff" + rosterRows.map(function (r) { return r.map(csvEscape).join(","); }).join("\r\n") + "\r\n";
    files["attendance.json"] = JSON.stringify((p.roster || []).map(function (s, i) {
      return { seq: s.序号 || (i + 1), sid_masked: maskSid(s.学号), status: s.状态 || "正常", remark: s.备注 || "" };
    }), null, 2) + "\n";
    files["danmaku.json"] = JSON.stringify((p.danmaku || []).map(function (d) {
      return { id: d.id, room: room, content: String(d.content || ""), nickname: pseudonym(d.nickname, salt),
        visible: d.visible !== false, created_at: d.created_at || "" };
    }), null, 2) + "\n";
    files["questions.json"] = JSON.stringify((p.questions || []).map(function (q) {
      return { id: q.id, stem: q.stem, options: q.options || [], answer_index: q.answer_index,
        published: q.published !== false, created_at: q.created_at || "" };
    }), null, 2) + "\n";
    files["answers.json"] = JSON.stringify((p.answers || []).map(function (a) {
      return { id: a.id, question_id: a.question_id, display_name: pseudonym(a.display_name, salt),
        choice: a.choice, created_at: a.created_at || "" };
    }), null, 2) + "\n";
    var statRows = [["题目ID", "题干", "选项", "选项内容", "人数", "占比(%)", "正确率(%)"]];
    (p.statsList || []).forEach(function (s) {
      (s.options || []).forEach(function (o) {
        statRows.push([s.questionId, s.stem, o.key, o.label, o.count, o.ratio,
          (s.correctRate == null ? "未记录答案" : s.correctRate)]);
      });
    });
    files["stats.csv"] = "\ufeff" + statRows.map(function (r) { return r.map(csvEscape).join(","); }).join("\r\n") + "\r\n";
    return { room: room, date: date, path: "课堂数据/" + date + "-" + room + "/", files: files };
  }

  return {
    VERSION: VERSION,
    STATUS: STATUS,
    sha256Hex: sha256Hex,
    maskSid: maskSid,
    pseudonym: pseudonym,
    isSidValid: isSidValid,
    validateRosterRows: validateRosterRows,
    previewRowFlags: previewRowFlags,
    computeQuestionStats: computeQuestionStats,
    statsToCsv: statsToCsv,
    hashTeacherCode: hashTeacherCode,
    verifyTeacherCode: verifyTeacherCode,
    dedupeById: dedupeById,
    pickBySeed: pickBySeed,
    buildArchive: buildArchive
  };
});
