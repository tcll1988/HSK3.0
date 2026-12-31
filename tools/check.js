#!/usr/bin/env node
/* 网站数据检查（Node 版）。在仓库根目录运行：
 *
 *     node tools/check.js
 *
 * 除了 tools/validate-core.js 的规则（和浏览器版 check.html 相同），还检查：
 * index.html 引用的文件是否存在；录音文件是否存在、是否为空、是否为 MP3；
 * audio/ 里有没有没被使用的文件；内容完全相同、读音却不同的录音（疑似放错）；
 * 汉字的花（data/flowers.js）和 data/vocab.js 是否一致；
 * 录音和 data/audio-release.json 记录的是否一致（替换录音后会提示）。
 * 有错误时退出码为 1。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const core = require("./validate-core.js");

const ROOT = path.resolve(__dirname, "..");
const DATA_FILES = ["data/vocab.js", "data/chars.js", "data/grammar.js", "data/grammar-ja.js", "data/grammar-notes.js", "data/grammar-practice.js"];

function loadData(root) {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of DATA_FILES) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }
  return core.collect(context.window);
}

function isMp3(buffer) {
  return buffer.length > 3 && ((buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0));
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(dir, item.name);
    return item.isDirectory() ? walk(full) : [full];
  });
}

/* 写字练习：每个书写字都有笔画数据，分组和文件名对得上，许可文件都在。 */
function checkWriting(root, report) {
  const context = { window: {}, strokes: {} };
  context.HSK_STROKES = (part) => Object.assign(context.strokes, part);
  vm.createContext(context);
  const run = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  if (!fs.existsSync(path.join(root, "data/writing.js"))) { report.error("写字", "data/writing.js 不存在。"); return; }
  run("data/chars.js");
  run("data/writing.js");
  const { HSK_CHARS: chars, HSK_WRITING: writing } = context.window;
  const every = new Set();
  for (const key of Object.keys(chars.write)) {
    const list = Array.from(chars.write[key].chars);
    for (let i = 0; i < list.length; i += writing.size) {
      const file = "data/strokes/" + key + "_" + String(i / writing.size + 1).padStart(2, "0") + ".js";
      if (!fs.existsSync(path.join(root, file))) { report.error("写字", file + " 不存在。"); continue; }
      context.strokes = {};
      run(file);
      for (const ch of list.slice(i, i + writing.size)) {
        every.add(ch);
        const item = context.strokes[ch];
        if (!item) { report.error("写字", file + " 里没有「" + ch + "」。书写字表改过以后，请重新运行 tools/strokes/build.py。"); continue; }
        if (!item.s.length || item.s.length !== item.m.length) report.error("写字", "「" + ch + "」的笔画数据不完整。");
        if (!!writing.japan[ch] !== !!item.j) report.error("写字", "「" + ch + "」和日本写法的对照，在 data/writing.js 和 " + file + " 里不一致。");
      }
    }
  }
  for (const ch of Object.keys(writing.japan)) if (!every.has(ch)) report.error("写字", "data/writing.js 里的「" + ch + "」不是书写字。");
  for (const file of ["ARPHICPL.txt", "animCJK-COPYING.txt", "hanzi-writer-LICENSE.txt", "README.md"]) {
    if (!fs.existsSync(path.join(root, "licenses", file))) report.error("写字", "licenses/" + file + " 不存在（公开笔画数据必须附上）。");
  }
}

/* 漢字的花：词和 data/vocab.js 一致，每个字段齐全，花的位置不重叠、不出画面。 */
function checkFlowers(root, data, report) {
  const file = path.join(root, "data/flowers.js");
  if (!fs.existsSync(file)) return;
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: "data/flowers.js" });
  const vocab = new Map((data.vocab || []).map((entry) => [entry.id, entry]));
  const world = { p: [390, 582], l: [760, 576] };
  const hub = { p: [195, 278], l: [380, 276] };
  const tones = ["55", "35", "21", "214", "51", "53"];
  const seen = new Set();
  for (const flower of context.window.HSK_FLOWERS) {
    const say = (message) => report.error("汉字的花", "「" + flower.ch + "」" + message);
    if (seen.has(flower.ch)) say("写了两次。");
    seen.add(flower.ch);
    const groups = new Set(flower.groups.map((group) => group.key));
    const names = new Set(flower.words.map((word) => word.hanzi));
    if (names.size !== flower.words.length) say("里有重复的词。");
    for (const word of flower.words) {
      const entry = vocab.get(word.id);
      const at = "的「" + word.hanzi + "」";
      if (!entry) { say(at + "：data/vocab.js 里没有 id " + word.id + "。"); continue; }
      for (const [mine, theirs] of [["hanzi", "hanzi"], ["pinyin", "pinyin"], ["audio", "audio"], ["lv", "level"]]) {
        if (word[mine] !== entry[theirs]) say(at + "：" + mine + " 是 " + word[mine] + "，data/vocab.js 是 " + entry[theirs] + "。");
      }
      const length = Array.from(word.hanzi).length;
      if (!word.hanzi.includes(flower.ch)) say(at + "里没有这个字。");
      if (word.py.join("") !== word.pinyin || word.py.length !== length) say(at + "：py 和 pinyin 对不上。");
      if (word.tone.length !== length || !word.tone.every((tone) => tones.includes(tone))) say(at + "：tone 每个字写一个，只能用 " + tones.join("、") + "。");
      if (!groups.has(word.g)) say(at + "：g 不是这朵花的组。");
      if (word.from && !names.has(word.from)) say(at + "：from 的词不在这朵花里。");
      if (!word.ja || !word.tag || !word.h || !word.x || !(word.k || flower.hint)) say(at + "：缺少说明文字。");
      if (new Set([word.a || word.ja.split("、")[0]].concat(word.no)).size !== 3) say(at + "：选项要有 3 个，不能重复。");
      if (!(word.at[0] < word.at[1])) say(at + "：at 的时间不对。");
      for (const screen of ["p", "l"]) {
        const [x, y] = word[screen];
        if (x < 50 || y < 50 || x > world[screen][0] - 50 || y > world[screen][1] - 62) say(at + "：位置 " + screen + " 超出画面。");
        if (Math.hypot(x - hub[screen][0], y - hub[screen][1]) < 118) say(at + "：位置 " + screen + " 离中间的字太近。");
        for (const other of flower.words) {
          if (other !== word && other.id > word.id && Math.hypot(x - other[screen][0], y - other[screen][1]) < 104) say(at + "：位置 " + screen + " 和「" + other.hanzi + "」太近。");
        }
      }
    }
  }
}

function checkFiles(root, data, report) {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const match of html.matchAll(/(?:src|href)="([^"#:]+?)(?:\?[^"]*)?"/g)) {
    if (!fs.existsSync(path.join(root, match[1]))) report.error("文件", "index.html 引用的 " + match[1] + " 不存在。");
  }
  for (const file of DATA_FILES.concat(["tools/validate-core.js"])) {
    if (!html.includes(file) && file.startsWith("data/")) report.error("文件", "index.html 没有加载 " + file + "。");
  }
  checkWriting(root, report);
  checkFlowers(root, data, report);
  if (!Array.isArray(data.vocab)) return;

  const used = new Map();
  for (const entry of data.vocab) {
    if (!entry || typeof entry.audio !== "string") continue;
    const list = used.get(entry.audio) || [];
    list.push(entry);
    used.set(entry.audio, list);
  }
  const hashes = new Map();
  let missing = 0;
  for (const [file, entries] of used) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) {
      missing += 1;
      if (missing <= 30) report.error("录音", file + " 不存在（" + entries.map((e) => e.id + " " + e.hanzi).join("、") + "）。");
      continue;
    }
    const buffer = fs.readFileSync(full);
    if (!buffer.length) { report.error("录音", file + " 是 0 字节的空文件。"); continue; }
    if (!isMp3(buffer)) report.error("录音", file + " 不是 MP3 文件。");
    const hash = crypto.createHash("sha256").update(buffer).digest("hex");
    const list = hashes.get(hash) || [];
    list.push({ file, entries });
    hashes.set(hash, list);
  }
  if (missing > 30) report.error("录音", "另有 " + (missing - 30) + " 个录音文件不存在。");

  // 不同文件内容完全相同，但朗读内容和读音都对不上：多半是复制错了文件。
  for (const list of hashes.values()) {
    if (list.length < 2) continue;
    if (!core.sameRecordingIsConsistent(list.flatMap((item) => item.entries))) {
      report.warning("录音", "这些文件内容完全相同，但词和读音都不同，请确认：" + list.map((item) => item.file + "（" + item.entries.map((e) => e.hanzi + " " + e.pinyin).join("、") + "）").join("；") + "。");
    }
  }

  const exampleAudio = new Set();
  for (const note of data.grammarNotes || []) {
    for (const pair of (note && note.ex) || []) {
      if (Array.isArray(pair) && typeof pair[3] === "string" && pair[3]) exampleAudio.add(pair[3]);
    }
  }
  for (const item of data.grammarPractice || []) {
    if (item && typeof item.audio === "string" && item.audio) exampleAudio.add(item.audio);
  }
  if (fs.existsSync(path.join(root, "audio/examples"))) {
    for (const file of exampleAudio) {
      const full = path.join(root, file);
      if (!fs.existsSync(full)) { report.error("录音", "例句录音 " + file + " 不存在。"); continue; }
      const buffer = fs.readFileSync(full);
      if (!buffer.length) report.error("录音", "例句录音 " + file + " 是 0 字节的空文件。");
      else if (!isMp3(buffer)) report.error("录音", "例句录音 " + file + " 不是 MP3 文件。");
    }
  }

  // audio/ 里没有被任何词或例句使用的文件，按文件夹合并成一行。
  const unused = new Map();
  for (const full of walk(path.join(root, "audio"))) {
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (!used.has(rel) && !exampleAudio.has(rel)) {
      const folder = path.dirname(rel);
      unused.set(folder, (unused.get(folder) || []).concat(path.basename(rel)));
    }
  }
  for (const [folder, files] of unused) {
    report.warning("录音", folder + " 里有 " + files.length + " 个没被使用的文件：" + files.slice(0, 5).join("、") + (files.length > 5 ? " 等" : "") + "。");
  }

  // 和发布清单比较：替换过录音时提醒更新 js/hsk.js 的 AUDIO_VERSION。
  const releasePath = path.join(root, "data/audio-release.json");
  if (fs.existsSync(releasePath)) {
    const release = JSON.parse(fs.readFileSync(releasePath, "utf8"));
    const recorded = new Map((release.recordings || []).map((r) => [r.path, r.sha256]));
    let changed = 0;
    for (const [hash, list] of hashes) for (const item of list) if (recorded.get(item.file) !== hash) changed += 1;
    if (changed) report.info("录音", changed + " 个录音和 data/audio-release.json（" + release.release + "）记录的不同。如果是有意替换，请修改 js/hsk.js 里的 AUDIO_VERSION，让学生的浏览器重新下载。");
    else report.info("录音", "所有录音都和发布清单 " + release.release + " 一致。");
  }
}

function run(root) {
  const result = { errors: [], warnings: [], info: [] };
  const report = {
    error: (area, message) => result.errors.push({ area, message }),
    warning: (area, message) => result.warnings.push({ area, message }),
    info: (area, message) => result.info.push({ area, message })
  };
  let data;
  try {
    data = loadData(root);
  } catch (error) {
    report.error("文件", "数据文件无法读取：" + error.message);
    return result;
  }
  const checked = core.validate(data);
  result.errors.push(...checked.errors);
  result.warnings.push(...checked.warnings);
  result.info.push(...checked.info);
  checkFiles(root, data, report);
  return result;
}

if (require.main === module) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  const result = run(root);
  const print = (label, list) => list.forEach((item) => console.log(label + " [" + item.area + "] " + item.message));
  print("错误", result.errors);
  print("请确认", result.warnings);
  print("信息", result.info);
  console.log("\n检查完毕：错误 " + result.errors.length + " 个，需要确认 " + result.warnings.length + " 个。");
  process.exitCode = result.errors.length ? 1 : 0;
}

module.exports = { run, loadData };
