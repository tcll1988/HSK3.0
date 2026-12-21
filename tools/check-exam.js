#!/usr/bin/env node
/* 样卷演习（exam/）的数据检查。在仓库根目录运行：
 *
 *     node tools/check-exam.js
 *
 * 检查每一级的题数和题号、答案和选项、图片、原卷页面、录音时间、日语译文和解说、拼音。
 * 装有 ffprobe 时，还会检查录音时间有没有超过录音的长度。
 * “错误”必须改；“请确认”是可能有问题、要由老师判断的地方。有错误时退出码为 1。
 * 也可以指定别的 exam 文件夹：node tools/check-exam.js <文件夹> */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { readCatalog, readPaper, readPinyin, strings, bare, HAN } = require('./exam-data.js');

const examDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'exam'));
const Core = require(path.join(examDir, 'core.js'));
const SPEAKERS = ['', '^', '男', '女', '问', '记者'];
const KANA = /[ぁ-ゖァ-ヺ]/;
const errors = [];
const warnings = [];

const lengths = {};
function lengthOf(file) {
  if (!(file in lengths)) {
    try {
      lengths[file] = Number(String(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { stdio: ['ignore', 'pipe', 'ignore'] })).trim());
    } catch { lengths[file] = 0; }
  }
  return lengths[file];
}

// 拼音的音节数（元音组的个数）应该和汉字数一致；儿化的“儿”不算一个音节。
function syllables(pinyin) {
  const plain = pinyin.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return (plain.match(/[aeiou]+/g) || []).length || (/^(ng|n|m|hng)$/.test(plain) ? 1 : 0);
}
function fits(word, pinyin) {
  const extra = word.length - syllables(pinyin);
  return extra === 0 || (extra > 0 && extra <= (word.match(/儿/g) || []).length && /r/.test(pinyin));
}

function checkPaper(id, info, sectionNames, sampleRoot) {
  const err = (message) => errors.push(`[${id}] ${message}`);
  const warn = (message) => warnings.push(`[${id}] ${message}`);
  const dir = path.join(examDir, 'papers', id);
  for (const file of [info.pdf, info.answers, ...Object.values(info.media || {})].filter(Boolean)) {
    if (!fs.existsSync(path.join(sampleRoot, file))) err('找不到原文件：' + file);
  }
  let paper;
  let pinyin;
  try { paper = readPaper(examDir, id); } catch (e) { err('paper.js 读不出来（多半是少了逗号或引号）：' + e.message); return 0; }
  try { pinyin = readPinyin(examDir, id); } catch (e) { err('pinyin.js 读不出来（多半是少了逗号或引号）：' + e.message); pinyin = []; }

  const images = new Set(fs.existsSync(path.join(dir, 'img')) ? fs.readdirSync(path.join(dir, 'img')).map((f) => f.replace(/\.webp$/, '')) : []);
  const used = new Set();
  const picture = (where, name) => {
    used.add(name);
    if (!images.has(name)) err(`${where}：没有图片 img/${name}.webp`);
  };
  const page = (where, n) => {
    if (!fs.existsSync(path.join(dir, 'pages', n + '.webp'))) err(`${where}：没有原卷页面 pages/${n}.webp`);
  };
  const clip = (where, range, track) => {
    const file = info.media && info.media[track || 'main'];
    if (!file) { err(`${where}：catalog.js 里没有录音“${track || 'main'}”`); return; }
    if (!Array.isArray(range) || range.length !== 2 || !(range[0] >= 0 && range[1] > range[0])) { err(`${where}：录音时间 ${JSON.stringify(range)} 不对，应写成 [开始秒,结束秒]`); return; }
    const length = lengthOf(path.join(sampleRoot, file));
    if (length && range[1] > length + 1) err(`${where}：录音时间到 ${range[1]} 秒，但录音只有 ${length.toFixed(1)} 秒`);
  };
  // 中文和译文成对出现的地方。
  const pair = (where, x, what) => {
    if (!x || typeof x.zh !== 'string' || !x.zh) { err(`${where}：${what}没有中文`); return; }
    if (KANA.test(x.zh)) err(`${where}：${what}的中文里有假名：${x.zh.slice(0, 30)}`);
    if (HAN.test(x.zh) && !x.ja) warn(`${where}：${what}没有日语译文：${x.zh.slice(0, 30)}`);
  };
  const spoken = (where, lines, range, track) => {
    let last = -1;
    for (const line of lines || []) {
      pair(where, line, '录音原文');
      if (!SPEAKERS.includes(line.who || '')) err(`${where}：说话人“${line.who}”不认识（可用：男 女 问 记者 ^ 或不写）`);
      if (!line.at) continue;
      clip(where, line.at, track);
      if (line.at[0] < last) err(`${where}：录音原文的时间顺序不对：${line.zh.slice(0, 20)}`);
      last = line.at[0];
      if (range && (line.at[0] < range[0] - 0.5 || line.at[1] > range[1] + 0.5)) err(`${where}：这句的时间 ${line.at.join('〜')} 不在录音片段 ${range.join('〜')} 里：${line.zh.slice(0, 20)}`);
    }
  };
  const options = (where, list) => {
    for (const o of list) {
      if (o.img) { picture(where, o.img); if (!o.ja) warn(`${where}：图片选项 ${o.img} 没有日语说明`); } else pair(where, o, '选项');
    }
  };
  const example = (where, x) => {
    if (x.audio) clip(where, x.audio);
    if (!x.note) warn(`${where}：没有解说`);
    spoken(where, x.lines);
    if (x.zh) pair(where, x, '题目');
    for (const o of x.images || []) picture(where, o.img);
    options(where, x.options || []);
    if (x.pick) options(where, [x.pick]);
  };

  const numbers = [];
  const ids = new Set();
  const sections = [];
  for (const part of paper.parts || []) {
    const name = `${part.id}`;
    if (ids.has(part.id)) err(`部分的编号 ${part.id} 重复了`);
    ids.add(part.id);
    if (!sectionNames[part.section]) err(`${name}：section“${part.section}”不认识`);
    if (sections[sections.length - 1] !== part.section) sections.push(part.section);
    if (!part.title || !part.how) err(`${name}：缺少 title 或 how`);
    if (part.example) example(name + ' 的例题', part.example);
    for (const set of part.sets) {
      const first = `第${set.questions[0].n}题`;
      if (set.audio) clip(first, set.audio, set.track);
      spoken(first, set.lines, set.audio, set.track);
      if (set.example) example(first + '的例题', set.example);
      for (const x of set.passage || []) pair(first, x, '文章');
      for (const x of [set.photo, set.figure]) if (x) picture(first, x.img);
      if (set.bank) options(first, set.bank);
      for (const p of set.pages || []) page(first, p);
      if (set.material) {
        for (const x of [set.material.intro, ...set.material.blocks.flatMap((b) => [b.title, ...(b.head || []), ...(b.items || []), ...(b.rows || []).flat()])]) pair(first, x, '材料');
      }
      const passage = (set.passage || []).map((x) => x.zh).join('');
      const placed = new Set();
      for (const q of set.questions) {
        const where = `第${q.n}题`;
        numbers.push(q.n);
        if (!q.page) err(`${where}：没有写原卷页码 page`); else page(where, q.page);
        if (q.audio) clip(where, q.audio, q.track || set.track);
        spoken(where, q.lines, q.audio, q.track || set.track);
        if (part.section === 'listening' && !q.audio && !set.audio) err(`${where}：听力题没有录音时间`);
        if (part.section === 'listening' && !q.lines && !set.lines) warn(`${where}：听力题没有录音原文`);
        if (q.zh) pair(where, q, '题目');
        if (q.ask && !q.askJa) warn(`${where}：问题没有日语译文：${q.ask}`);
        if (q.img) { picture(where, q.img); if (!q.alt) warn(`${where}：图片没有说明 alt`); }
        for (const x of q.images || []) picture(where, x.img);
        if (q.options) options(where, q.options);
        // 翻译题的参考答案就是原文的译文，不需要再译成日语。
        for (const key of ['official', 'sample']) if (q[key] && !q.en) pair(where, q[key], key === 'official' ? '官方参考答案' : '参考答案');
        if (!q.why && !q.tip) warn(`${where}：没有日语解说`);

        const kind = Core.kindOf(set, q);
        if (kind === 'choice' || kind === 'order') {
          const list = Core.choices(set, q);
          const right = list.find((o) => o.v === q.answer);
          if (!right) err(`${where}：答案“${q.answer}”不在选项 ${list.map((o) => o.v).join('')} 里`);
          else if (right.used || right.fixed) err(`${where}：答案“${q.answer}”是例题用过的或位置已固定的选项`);
          if (list.length < 2) err(`${where}：选项少于两个`);
          if (kind === 'order') {
            if (!q.pos) err(`${where}：排序题没有写位置 pos`);
            if (placed.has('p' + q.pos) || placed.has(q.answer)) err(`${where}：排序题的位置或答案重复`);
            placed.add('p' + q.pos).add(q.answer);
          }
          if (passage && !q.options && !passage.includes(`【${q.n}】`)) err(`${where}：文章里没有空格【${q.n}】`);
        } else if (kind === 'char') {
          if (!/^[㐀-鿿]$/.test(q.answer)) err(`${where}：写汉字的题，答案要写一个字（现在是“${q.answer}”）`);
          if (!/（　）/.test(q.zh || '')) err(`${where}：题目里没有空格（　）`);
        } else if (kind === 'free') {
          if (!q.sample && !q.official) err(`${where}：没有参考答案`);
        } else if (kind === 'speak') {
          if (!(q.speak > 0)) err(`${where}：没有写作答时间 speak（秒）`);
          if (!q.sample && !q.official && !q.lines) err(`${where}：没有参考答案`);
        }
      }
    }
  }
  numbers.forEach((n, i) => { if (n !== i + 1) err(`题号应该是 ${i + 1}，写成了 ${n}`); });
  if (numbers.length !== info.count) err(`有 ${numbers.length} 题，但 catalog.js 里写的是 ${info.count} 题`);
  if (sections.join() !== Object.keys(info.minutes || {}).join()) err(`分野的顺序 ${sections.join('、')} 和 catalog.js 的 minutes 不一致`);
  for (const name of images) if (!used.has(name)) warn(`图片 img/${name}.webp 没有用到`);

  // 拼音
  const list = strings(paper);
  const table = new Map(pinyin.map((s) => [bare(s), s]));
  const known = new Set(list.map((x) => x.text));
  for (const { text, where } of list) if (!table.has(text)) warn(`${where}：没有拼音：${text.slice(0, 30)}（可以运行 node tools/exam-pinyin.js ${id}）`);
  for (const [text, marked] of table) {
    if (!known.has(text)) warn(`pinyin.js 里有没用到的句子：${text.slice(0, 30)}`);
    if (!/[{}]/.test(marked)) continue;   // 整句都没有 { }，是故意不标的（如汉字部件）
    const rest = marked.replace(/[㐀-鿿〇]+\{[^{}]+\}/g, '');
    if (/[{}]/.test(rest)) err(`pinyin.js 的写法不对，应该是 语{拼音}：${marked.slice(0, 40)}`);
    else if (HAN.test(rest)) warn(`有的字没有拼音：${marked.slice(0, 40)}`);
    for (const m of marked.matchAll(/([㐀-鿿〇]+)\{([^{}]+)\}/g)) if (!fits(m[1], m[2])) warn(`拼音和字数不一致：${m[0]}`);
  }
  return numbers.length;
}

const catalog = readCatalog(examDir);
const ids = Object.keys(catalog.paperCatalog);
const page = path.join(examDir, 'index.html');
if (fs.existsSync(page)) {
  const versions = [...new Set([...fs.readFileSync(page, 'utf8').matchAll(/\?v=([^"]*)/g)].map((m) => m[1]))];
  if (versions.length !== 1) errors.push(`exam/index.html 里的版本号要全部一样，现在有：${versions.join('、')}`);
}
let total = 0;
for (const id of ids) total += checkPaper(id, catalog.paperCatalog[id], catalog.sectionNames, path.join(examDir, catalog.sampleRoot));
console.log(`样卷 ${ids.length} 份，共 ${total} 题。`);
for (const message of errors) console.log('错误 ' + message);
for (const message of warnings) console.log('请确认 ' + message);
console.log(`检查完毕：错误 ${errors.length} 个，需要确认 ${warnings.length} 个。`);
if (errors.length) process.exitCode = 1;
