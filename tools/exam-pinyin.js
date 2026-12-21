#!/usr/bin/env node
/* 给样卷演习（exam/）的中文句子补拼音。在仓库根目录运行：
 *
 *     node tools/exam-pinyin.js            只看哪些句子没有拼音
 *     node tools/exam-pinyin.js S3         把三级缺的拼音写进 exam/papers/S3/pinyin.js
 *     node tools/exam-pinyin.js all        所有级别都写
 *
 * 什么时候用：改了 paper.js 里的中文句子，或加了新的句子以后。
 * 做法：先用同一句旧拼音里的词，再用各级已有的词和词汇大纲，从左到右找最长的词。
 * 已经有拼音的句子不会改动；paper.js 里已经没有的句子会从 pinyin.js 里去掉。
 * 新写的拼音是推测的，多音字可能不对，请老师按屏幕上列出的句子逐句核对。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { load, readCatalog, readPaper, readPinyin, strings, bare, HAN } = require('./exam-data.js');

const root = path.join(__dirname, '..');
const examDir = path.resolve(process.env.EXAM_DIR || path.join(root, 'exam'));
const request = process.argv[2] || '';
const ids = Object.keys(readCatalog(examDir).paperCatalog);
if (request && request !== 'all' && !ids.includes(request)) {
  console.log(`没有“${request}”。可以写：all ${ids.join(' ')}`);
  process.exit(1);
}

const WORD = /([㐀-鿿〇]+)\{([^{}]+)\}/g;
const lower = (s) => s[0].toLowerCase() + s.slice(1);
// 词 → 最常见的读音。句首的大写不算；人名、地名等一直大写的词保留大写。
function readings(lists) {
  const seen = new Map();
  for (const list of lists) for (const s of list) for (const [, word, pinyin] of s.matchAll(WORD)) {
    if (!seen.has(word)) seen.set(word, new Map());
    const m = seen.get(word);
    m.set(pinyin, (m.get(pinyin) || 0) + 1);
  }
  const out = new Map();
  for (const [word, m] of seen) {
    const all = [...m];
    const merged = new Map();
    for (const [p, n] of all) {
      const key = p !== lower(p) && m.has(lower(p)) ? lower(p) : p;
      merged.set(key, (merged.get(key) || 0) + n);
    }
    out.set(word, [...merged].sort((a, b) => b[1] - a[1])[0][0]);
  }
  return out;
}

const every = new Map(ids.map((id) => [id, readPinyin(examDir, id)]));
const common = readings([...every.values()].map((list) => list.filter((s) => s.includes('{'))));
// 只在句首出现过的普通词会留下大写，用词汇大纲的写法改回小写。
const syllabus = new Map();
for (const e of load(path.join(root, 'data/vocab.js'), ['HSK_VOCAB']).HSK_VOCAB) {
  const word = e.hanzi.replace(/\d+$/, '');
  if (!syllabus.has(word)) syllabus.set(word, e.pinyin.split('/')[0].trim());
}
for (const [word, pinyin] of common) if (syllabus.has(word) && syllabus.get(word) === lower(pinyin)) common.set(word, lower(pinyin));

const tone = (pinyin) => { const m = pinyin.normalize('NFD').match(/[̄́̌̀]/); return m ? '̄́̌̀'.indexOf(m[0]) + 1 : 0; };
function annotate(text, own) {
  const look = (word) => own.get(word) || common.get(word) || syllabus.get(word);
  const parts = [];
  for (let i = 0; i < text.length;) {
    if (!HAN.test(text[i])) { parts.push({ t: text[i++] }); continue; }
    let n = 1;
    while (n < 10 && i + n < text.length && HAN.test(text[i + n])) n++;
    while (n > 1 && !look(text.slice(i, i + n))) n--;
    const word = text.slice(i, i + n);
    parts.push({ w: word, p: look(word) || '' });
    i += n;
  }
  const sentence = /[。！？]/.test(text);
  let start = true;
  parts.forEach((x, k) => {
    if (!x.w) {
      if (/[。！？\n]/.test(x.t)) start = true; else if (!/[“‘《（\s<>u/]/.test(x.t)) start = false;
      return;
    }
    // 单独的“一”“不”按后面的声调变调。
    const next = parts[k + 1];
    if ((x.w === '一' || x.w === '不') && next && next.w && next.p) {
      const fourth = tone(next.p) === 4 || next.w === '个';
      x.p = x.w === '一' ? (fourth ? 'yí' : 'yì') : (fourth ? 'bú' : 'bù');
    }
    if (sentence && start && x.p) x.p = x.p[0].toUpperCase() + x.p.slice(1);
    start = false;
  });
  return { marked: parts.map((x) => (x.w ? (x.p ? `${x.w}{${x.p}}` : x.w) : x.t)).join(''), unknown: parts.filter((x) => x.w && !x.p).map((x) => x.w) };
}

let missing = 0;
for (const id of ids) {
  const list = strings(readPaper(examDir, id));
  const table = new Map(every.get(id).map((s) => [bare(s), s]));
  const known = new Set(list.map((x) => x.text));
  const old = [...table].filter(([text]) => !known.has(text)).map(([, marked]) => marked);
  const lacking = list.filter((x) => !table.has(x.text));
  if (!lacking.length && !old.length) continue;
  missing += lacking.length;
  const write = request === 'all' || request === id;
  console.log(`[${id}] 没有拼音的句子 ${lacking.length} 个，已经不用的旧句子 ${old.length} 个${write ? '' : `（写入：node tools/exam-pinyin.js ${id}）`}`);
  const own = readings([old]);
  for (const { text, where } of lacking) {
    if (!write) { console.log(`  ${where}：${text}`); continue; }
    const { marked, unknown } = annotate(text, own);
    table.set(text, marked);
    console.log(`  请核对 ${where}：${marked}${unknown.length ? `　※没找到读音：${unknown.join('、')}` : ''}`);
  }
  if (!write) continue;
  const file = path.join(examDir, 'papers', id, 'pinyin.js');
  const head = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('window.examPinyin')[0] : '';
  fs.writeFileSync(file, head + 'window.examPinyin=[\n' + list.map((x) => JSON.stringify(table.get(x.text))).join(',\n') + '\n];\n');
  console.log(`  已写入 ${path.relative(root, file)}`);
}
if (!missing) console.log('所有句子都有拼音。');
