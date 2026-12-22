// サンプル問題演習（exam/）のテスト：データ検査と逆テスト、ピンインの道具、計算部分、ブラウザーでの操作。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const { readCatalog, readPaper, readPinyin, strings, bare } = require('../tools/exam-data.js');
const Core = require('../exam/core.js');

const ROOT = path.resolve(__dirname, '..');
const EXAM = path.join(ROOT, 'exam');
const FILE = 'file://' + EXAM + '/index.html';
const PAPERS = Object.keys(readCatalog(EXAM).paperCatalog);
const launch = () => chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
});
const run = (tool, args, env = {}) => spawnSync(process.execPath, [path.join(ROOT, 'tools', tool), ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

// exam/ のうち1つの級だけを写した作業用フォルダー。
function sandbox(id, change) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-'));
  const dir = path.join(tmp, 'exam');
  fs.mkdirSync(path.join(dir, 'papers'), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'HSK3.0_新版样卷'), path.join(tmp, 'HSK3.0_新版样卷'));
  fs.copyFileSync(path.join(EXAM, 'core.js'), path.join(dir, 'core.js'));
  fs.cpSync(path.join(EXAM, 'papers', id), path.join(dir, 'papers', id), { recursive: true });
  const others = PAPERS.filter((x) => x !== id).join('|');
  fs.writeFileSync(path.join(dir, 'catalog.js'), fs.readFileSync(path.join(EXAM, 'catalog.js'), 'utf8').replace(new RegExp(`^ (${others}):.*\\n`, 'gm'), ''));
  const file = path.join(dir, 'papers', id, 'paper.js');
  const paper = readPaper(EXAM, id);
  change(paper, dir);
  fs.writeFileSync(file, 'window.examPaper=' + JSON.stringify(paper) + ';\n');
  return { dir, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

test('exam data passes the checker without errors or warnings', () => {
  const result = run('check-exam.js', []);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /样卷 11 份，共 515 题/);
  assert.match(result.stdout, /错误 0 个，需要确认 0 个/, result.stdout);
});

test('the exam checker catches deliberate mistakes (reverse test)', () => {
  const box = sandbox('S1', (paper, dir) => {
    const q = Object.fromEntries(paper.parts.flatMap((p) => p.sets.flatMap((s) => s.questions)).map((x) => [x.n, x]));
    q[1].answer = 'Z';
    q[2].audio = [900, 950];
    q[3].page = 99;
    delete q[4].why; delete q[4].tip;
    q[5].options[0].img = 'nothing';
    q[21].zh = 'テスト' + q[21].zh;
    q[40].n = 41;
    const file = path.join(dir, 'papers', 'S1', 'pinyin.js');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('飞机{fēijī}', '飞机{fēi}'));
  });
  try {
    const out = run('check-exam.js', [box.dir]);
    assert.equal(out.status, 1);
    for (const line of [/第1题：答案“Z”不在选项 ABC 里/, /第3题：没有原卷页面 pages\/99\.webp/, /第4题：没有日语解说/, /第5题：没有图片 img\/nothing\.webp/, /第21题：题目的中文里有假名/, /第21题：没有拼音/, /题号应该是 40，写成了 41/, /拼音和字数不一致：飞机\{fēi\}/]) assert.match(out.stdout, line);
    if (spawnSync('ffprobe', ['-version']).status === 0) assert.match(out.stdout, /第2题：录音时间到 950 秒，但录音只有/);
  } finally { box.done(); }
});

test('the pinyin tool fills in changed sentences only', () => {
  const box = sandbox('K3', (paper) => { paper.parts[0].sets[0].questions[0].lines[0].zh = '汉字的历史很长，也很有意思。'; });
  try {
    const before = readPinyin(box.dir, 'K3');
    const env = { EXAM_DIR: box.dir };
    assert.match(run('exam-pinyin.js', [], env).stdout, /\[K3\] 没有拼音的句子 1 个，已经不用的旧句子 1 个/);
    assert.deepEqual(readPinyin(box.dir, 'K3'), before, 'looking does not write');
    assert.match(run('exam-pinyin.js', ['K3'], env).stdout, /请核对 第1题：汉字\{Hànzì\}/);
    const after = readPinyin(box.dir, 'K3');
    assert.equal(after.filter((s) => !before.includes(s)).length, 1);
    assert.deepEqual(after.map(bare), strings(readPaper(box.dir, 'K3')).map((x) => x.text));
    assert.match(run('check-exam.js', [box.dir]).stdout, /错误 0 个，需要确认 0 个/);
  } finally { box.done(); }
});

test('core: texts, units, marking and the position in the recording', () => {
  const table = Core.pinyinTable(['今天{jīntiān}<u>很{hěn}好{hǎo}</u>。', '第{dì}【58】条{tiáo}']);
  assert.deepEqual(Core.pieces('今天<u>很好</u>。', table), [{ w: '今天', p: 'jīntiān' }, { u: true }, { w: '很', p: 'hěn' }, { w: '好', p: 'hǎo' }, { u: false }, { t: '。' }]);
  assert.deepEqual(Core.pieces('第【58】条', table).map((x) => x.blank), [undefined, 58, undefined]);
  assert.deepEqual(Core.pieces('没有拼音（　）', table), [{ t: '没有拼音' }, { blank: 0 }]);
  assert.deepEqual(Core.quotes('「打扰」は「じゃまをする」です。'), [{ zh: '打扰' }, { ja: 'は' }, { ja: '「じゃまをする」' }, { ja: 'です。' }]);
  assert.deepEqual(Core.speech([10, 60], [{ at: [11, 14] }, { at: [15, 20] }, { n: 88, at: [30, 33] }]), [10, 20.7]);

  let total = 0;
  for (const id of PAPERS) {
    const paper = readPaper(EXAM, id);
    const units = Core.units(paper);
    const order = Core.arrange(units, 'random');
    assert.deepEqual([...new Set(order.map((u) => u.part.id))], paper.parts.map((p) => p.id), id + ': random order keeps the parts');
    assert.deepEqual(order.map((u) => u.id).sort((a, b) => a - b), units.map((u) => u.id), id);
    for (const { set, qs } of units) for (const q of qs) {
      total += 1;
      if (Core.automatic(set, q)) assert.equal(Core.judge(set, q, q.answer), true, id + q.n);
    }
  }
  assert.equal(total, 515);

  const s79 = readPaper(EXAM, 'S79');
  const [short] = s79.parts.find((p) => p.id === 'R3').sets;
  const answer = short.questions[0];
  for (const a of answer.answer.split('/')) assert.equal(Core.outcome(short, answer, { v: a + '。' }), 'right');
  assert.equal(Core.outcome(short, answer, { v: '别的' }), 'check');
  assert.equal(Core.outcome(short, answer, { v: '别的', self: 'ok' }), 'right');
  assert.equal(Core.outcome(short, answer, undefined), 'none');

  // 通し音声：問題はいつも「最後に始まったもの」。リスニングの全部の問題が順番に出ます。
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S79']) {
    const paper = readPaper(EXAM, id);
    const line = Core.timeline(paper);
    const shown = [...new Set(line.map(([t]) => Core.questionAt(line, t + 0.01)))];
    const numbers = paper.parts.filter((p) => p.section === 'listening').flatMap((p) => p.sets.flatMap((s) => s.questions.map((q) => q.n)));
    assert.deepEqual(shown, [...shown].sort((a, b) => a - b), id);
    assert.ok(shown.every((n) => numbers.includes(n)), id);
    assert.equal(Core.questionAt(line, 0), null, id);
  }
});

// 長い録音の途中から再生できるよう、Range リクエストに応えるサーバー（GitHub Pages と同じ）。serve(false) は応えません。
function serve(ranges = true) {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };
  const server = http.createServer((req, res) => {
    const file = path.resolve(ROOT + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    const size = fs.statSync(file).size;
    const type = types[path.extname(file)] || 'application/octet-stream';
    const range = ranges && /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    const [start, end] = range ? [Number(range[1] || 0), range[2] ? Math.min(Number(range[2]), size - 1) : size - 1] : [0, size - 1];
    res.writeHead(range ? 206 : 200, { 'Content-Type': type, ...(ranges ? { 'Accept-Ranges': 'bytes' } : {}), 'Content-Length': end - start + 1, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// 1つの画面を新しい記録で開きます。JavaScript のエラーがあれば最後に失敗します。
async function visit(browser, base, use, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.open = async (url) => {
    await page.goto('about:blank');
    await page.goto(base + url);
    await page.locator('main > *:not(noscript)').first().waitFor();
  };
  try { await use(page); } finally { await context.close(); }
  assert.deepEqual(errors, []);
}
const answers = (id) => Object.fromEntries(readPaper(EXAM, id).parts.flatMap((p) => p.sets.flatMap((s) => s.questions)).map((q) => [q.n, q.answer]));
const option = (page, n, v) => page.locator(`#q${n} .options [data-v="${v}"]`);
const next = (page) => page.locator('.steps > :last-child');

test('browser: every question of every paper can be shown in practice, exam and review', async () => {
  const browser = await launch();
  try {
    await visit(browser, FILE, async (page) => {
      await page.open('');
      assert.equal(await page.locator('.paper-card').count(), PAPERS.length);
      let total = 0;
      for (const id of PAPERS) {
        await page.open('?paper=' + id + '#home');
        assert.equal(await page.locator('.part-list li').count(), readPaper(EXAM, id).parts.length, id);
        const links = await page.locator('.files a').evaluateAll((list) => list.map((a) => decodeURIComponent(new URL(a.href).pathname)));
        assert.ok(links.length >= 2 && links.every((f) => fs.existsSync(f)), id + ' ' + links);
        total += await page.evaluate(() => {
          let count = 0;
          for (const mode of ['practice', 'exam', 'review']) for (const unit of allUnits) {
            const ans = {};
            for (const q of unit.qs) ans[q.n] = mode === 'review' ? { v: q.answer || '我', self: undefined } : undefined;
            const view = unitView(unit, { mode, get: (n) => ans[n], set(n, a) { ans[n] = a; }, changed() {} });
            document.querySelector('main').append(view.root);
            if (view.root.querySelectorAll('.q').length !== unit.qs.length) throw new Error(mode + unit.id);
            for (const img of view.root.querySelectorAll('.option img, .photo img')) if (!img.alt) throw new Error('alt ' + unit.id);
            if (mode === 'practice') count += unit.qs.length;
            view.root.remove();
          }
          return count;
        });
      }
      assert.equal(total, 515);
    });
  } finally { await browser.close(); }
});

test('browser: practice from a folder and from a server', async (t) => {
  const server = await serve();
  const browser = await launch();
  const sites = { 'file://': FILE, 'http://': 'http://127.0.0.1:' + server.address().port + '/exam/index.html' };
  try {
    for (const [name, base] of Object.entries(sites)) await t.test(name, () => visit(browser, base, async (page) => {
      // 音声は問題の範囲だけを流し、終わりで止まって頭に戻ります。
      await page.open('?paper=S2#practice/L1');
      await page.locator('#q1 .play').click();
      await page.waitForFunction(() => { const c = clipOf(questionOf.get(1).q.audio); return ExamPlayer.playing(c) && ExamPlayer.position(c) > c.start + 0.4; });
      await page.evaluate(() => { const c = clipOf(questionOf.get(1).q.audio); ExamPlayer.seek(c, c.end - 0.8); });
      await page.waitForFunction(() => { const c = clipOf(questionOf.get(1).q.audio); return !ExamPlayer.playing(c) && ExamPlayer.position(c) === c.start; });

      // 間違えると正解と解説が出て、正解を選ぶまで先へ進めません。
      assert.equal(await next(page).isDisabled(), true);
      await option(page, 1, 'A').click();
      await page.locator('#q1 .feedback.wrong').waitFor();
      assert.match(await page.locator('#q1 .verdict').textContent(), /正解は B です/);
      assert.match(await page.locator('#q1 .transcript').textContent(), /バスケットボール/);
      assert.equal(await next(page).isDisabled(), true);
      await option(page, 1, 'B').click();
      await page.locator('#q1 .feedback.right').waitFor();
      // 音声の内容：流れている文に印が付き、1文だけ聞くこともできます。
      await page.locator('#q1 .play').click();
      await page.evaluate(() => { const { q } = questionOf.get(1); ExamPlayer.seek(clipOf(q.audio), q.lines[0].at[0] + 0.2); });
      await page.locator('#q1 .transcript .line.now').waitFor();
      await page.locator('#q1 .line-play').click();
      await page.waitForFunction(() => ExamPlayer.playing(clipOf(questionOf.get(1).q.lines[0].at)));
      await page.waitForFunction(() => !ExamPlayer.playing(clipOf(questionOf.get(1).q.lines[0].at)));
      assert.equal(await page.locator('#q1 .transcript .line.now').count(), 0);

      // 「自動で再生」を選ぶと、次の問題の音声がすぐに流れます。
      await page.evaluate(() => { prefs.auto = true; savePrefs(); });
      await next(page).click();
      await page.locator('#q2').waitFor();
      await page.waitForFunction(() => ExamPlayer.playing(clipOf(questionOf.get(2).q.audio)));
      // キーボードでも選べます。読み直しても続きから。
      await page.keyboard.press(answers('S2')[2]);
      await page.locator('#q2 .feedback.right').waitFor();
      await page.keyboard.press('Enter');
      await page.locator('#q3').waitFor();
      await page.reload();
      await page.locator('#q3').waitFor();
      assert.match(await page.locator('.bar .counter').textContent(), /^2 \/ /);

      // 間違えた問題は「要復習」に入り、1回で正解すると外れます。
      await page.open('?paper=S2#home');
      assert.match(await page.locator('.hero-actions').textContent(), /要復習の 1問/);
      await page.open('?paper=S2#practice/review');
      await option(page, 1, 'B').click();
      await next(page).click();
      await page.locator('.result .score').waitFor();
      assert.equal(await page.locator('.result h1').textContent(), '1 / 1問　1回目で正解');
      await page.open('?paper=S2#home');
      assert.doesNotMatch(await page.locator('.hero-actions').textContent(), /要復習/);
      assert.equal(await page.locator('.history li').count(), 1);
    }));
  } finally { await browser.close(); server.close(); }
});

test('browser: an ignored jump is repeated, and a server that cannot start in the middle is explained', async () => {
  const servers = [await serve(), await serve(false)];
  const [good, plain] = servers.map((s) => 'http://127.0.0.1:' + s.address().port + '/exam/index.html');
  const browser = await launch();
  try {
    // 最初の位置合わせを聞き流す端末のまね。
    await visit(browser, good, async (page) => {
      await page.addInitScript(() => {
        const media = HTMLMediaElement.prototype;
        const time = Object.getOwnPropertyDescriptor(media, 'currentTime'), src = Object.getOwnPropertyDescriptor(media, 'src');
        window.ignored = 0;
        Object.defineProperty(media, 'currentTime', { ...time, set(v) { if (window.ignored++) time.set.call(this, v); } });
        Object.defineProperty(media, 'src', { ...src, set(v) { src.set.call(this, v.replace(/#t=.*/, '')); } });
      });
      await page.open('?paper=S2#practice/L1');
      await page.locator('#q1 .play').click();
      await page.waitForFunction(() => { const c = clipOf(questionOf.get(1).q.audio); return ExamPlayer.playing(c) && ExamPlayer.position(c) > c.start + 0.4; });
      assert.ok(await page.evaluate(() => window.ignored) >= 2);
      assert.equal(await page.locator('#q1 .player-error').isVisible(), false);
    });
    await visit(browser, plain, async (page) => {
      await page.open('?paper=S2#practice/L1');
      await page.locator('#q1 .play').click();
      await page.locator('#q1 .player-error').waitFor();
      assert.match(await page.locator('#q1 .player-error').textContent(), /録音の途中から再生できません/);
    });
  } finally { await browser.close(); servers.forEach((s) => s.close()); }
});

test('browser: ordering, writing and speaking', async () => {
  const browser = await launch();
  try {
    await visit(browser, FILE, async (page) => {
      // 並べ替え：同じ段落は1か所だけ。全部選ぶと答え合わせができます。
      await page.open('?paper=S79#practice/R2');
      assert.equal(await option(page, 62, 'E').isDisabled(), true, 'the fixed paragraph');
      const right = answers('S79');
      await option(page, 63, right[62]).click();
      for (const n of [62, 64, 65, 66]) await option(page, n, right[n]).click();
      assert.equal(await page.locator('.check-order').isDisabled(), true);
      await option(page, 63, right[63]).click();
      await page.locator('.check-order').click();
      assert.equal(await page.locator('.feedback.right').count(), 5);
      assert.match(await page.locator('.bank h3').textContent(), /正しい順番/);

      // 漢字1字：日本の漢字を入れると、その字だと教えます。
      await page.open('?paper=S3#q62');
      await page.locator('#q62 input').fill('該');
      await page.keyboard.press('Enter');
      assert.match(await page.locator('#q62 .verdict').textContent(), /「該」は日本の漢字です。正解は「该」です/);
      await page.locator('#q62 input').fill('该');
      await page.locator('#q62 form button').click();
      await page.locator('#q62 .feedback.right').waitFor();

      // 短い答え：公式の解答と違っても、自分で「合っていた」にできます。
      await page.open('?paper=S79#q67');
      await page.locator('#q67 input').fill('河南');
      await page.locator('#q67 form button').click();
      assert.match(await page.locator('#q67 .verdict').textContent(), /公式の解答：/);
      await page.locator('#q67 .choice-ok').click();
      assert.equal(await page.evaluate(() => state.record[67].ok), 1);

      // 作文：書いたものは残り、解答例を見て自分で確かめます。
      await page.open('?paper=S4#practice/W1');
      await page.locator('textarea').fill('我可以用手机结账吗？');
      assert.equal(await page.locator('.count').textContent(), '9字');
      await page.reload();
      assert.equal(await page.locator('textarea').inputValue(), '我可以用手机结账吗？');
      await page.locator('.show-sample').click();
      assert.match(await page.locator('.sample h4').first().textContent(), /公式の解答例/);
      await page.locator('.choice-ng').click();
      assert.equal(await next(page).isDisabled(), false);

      // 話す：録音して聞き直せます。画面を離れるとマイクを閉じます。
      await page.open('?paper=K3#practice/P1');
      await page.locator('.recorder .solid').click();
      await page.locator('.recorder.is-recording').waitFor();
      assert.equal(await page.evaluate(() => ExamRecorder.recording()), true);
      await page.waitForTimeout(600);
      await page.locator('.recorder .solid').click();
      await page.locator('.rec-result audio').waitFor();
      await page.locator('.recorder button').click();
      await page.locator('.recorder.is-recording').waitFor();
      await page.locator('.bar-back').click();
      await page.locator('.hero').waitFor();
      assert.equal(await page.evaluate(() => ExamRecorder.recording()), false);
    });
  } finally { await browser.close(); }
});

test('browser: mock exam with the full recording, marking and review', async () => {
  const server = await serve();
  const browser = await launch();
  try {
    await visit(browser, 'http://127.0.0.1:' + server.address().port + '/exam/index.html', async (page) => {
      await page.open('?paper=S1#exam');
      await page.locator('.setup .big').click();
      await page.locator('.exam-audio .play').click();
      const part2 = readPaper(EXAM, 'S1').parts[1];
      const q6 = part2.sets[0].questions[0];
      // 録音が次の部分に入ると画面も移ります。自分で戻ったときは、同じ問題の間は引き戻しません。
      await page.evaluate((t) => ExamPlayer.seek({ src: samplePath(paperInfo.media.main), start: 0, end: Infinity }, t), q6.audio[0] + 0.3);
      await page.locator(`#q${q6.n}.now`).waitFor();
      await page.locator('.exam-tabs button').first().click();
      await page.waitForTimeout(900);
      assert.equal(await page.locator('#q1').count(), 1);
      assert.equal(await page.evaluate(() => ExamPlayer.playing({ src: samplePath(paperInfo.media.main), start: 0, end: Infinity })), true, 'the recording goes on');

      await option(page, 1, 'C').click();
      await option(page, 2, 'A').click();
      assert.equal(await page.locator('.unit .feedback, .unit .option.right, .unit .option.wrong').count(), 0, 'no marking during the exam');
      await page.reload();
      assert.equal(await page.locator('#q1 .option.chosen').getAttribute('data-v'), 'C');
      const at = await page.evaluate(() => ExamPlayer.position({ src: samplePath(paperInfo.media.main), start: 0, end: Infinity }));
      assert.ok(at >= q6.audio[0], 'the recording continues from where it was: ' + at);

      // 分野を終えるときは、答えていない問題を確かめます。
      for (let i = 0; i < 9 && !(await page.locator('.steps .solid').textContent()).includes('終えて'); i++) await page.locator('.steps .solid').click();
      await page.locator('.steps .solid').click();
      assert.match(await page.locator('#dialog-text').textContent(), /まだ答えていない問題が 18問 あります（問3、/);
      await page.locator('#accept').click();
      await page.locator('.exam-bar strong', { hasText: '読解' }).waitFor();
      assert.match(await page.locator('.exam-bar .timer').textContent(), /残り \d+:\d\d/);
      for (let i = 0; i < 9 && !(await page.locator('.steps .solid').textContent()).includes('採点'); i++) await page.locator('.steps .solid').click();
      await page.locator('.steps .solid').click();
      await page.locator('#accept').click();
      await page.locator('.result .score').waitFor();
      const key = answers('S1');
      const score = (key[1] === 'C') + (key[2] === 'A');
      assert.equal(await page.locator('.result h1').textContent(), score + ' / 40問　正解');
      assert.equal(await page.locator('.part-results .none').count(), 38);
      await page.locator('.part-results a').first().click();
      assert.match(await page.locator('#q1 .verdict').textContent(), /あなたの解答：C/);
      assert.equal(await page.locator('#q1 button.option').count(), 0, 'answers cannot be changed in the review');

      // 1つの分野だけ。漢字を書いて Enter を押しても正誤は出ず、次の欄へ移ります。
      await page.open('?paper=S2#exam');
      await page.locator('.one-section button', { hasText: '筆記' }).click();
      await page.locator('.steps .solid').click();
      for (const [n, text] of [[56, '大'], [57, '可']]) {
        await page.locator(`#q${n} input`).fill(text);
        await page.keyboard.press('Enter');
        assert.equal(await page.locator(`#q${n + 1} input`).evaluate((e) => e === document.activeElement), true);
        assert.deepEqual(await page.evaluate((i) => state.exam.ans[i], n), { v: text });
      }
      assert.equal(await page.locator('.unit .feedback').count(), 0);
    });
  } finally { await browser.close(); server.close(); }
});

test('browser: pinyin, word lookup, random order and old records', async () => {
  const browser = await launch();
  try {
    await visit(browser, FILE, async (page) => {
      // 1・2級ははじめからピンインを表示。切り替えは覚えておきます。
      await page.open('?paper=S1#q21');
      const reading = page.locator('#q21 rt').first();
      assert.equal(await reading.isVisible(), true);
      const word = page.locator('#q21 .stem .w', { hasText: '再见' });
      await page.locator('.switch').click();
      assert.equal(await reading.isVisible(), false);
      await page.reload();
      assert.equal(await page.locator('#q21 rt').first().isVisible(), false);

      // 単語の意味は、答えた後にだけ調べられます。
      await word.click();
      assert.equal(await page.locator('.look').count(), 0);
      await option(page, 21, answers('S1')[21]).click();
      await word.click();
      await page.locator('.look li').first().waitFor();
      assert.match(await page.locator('.look').textContent(), /級/);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.look').count(), 0);

      // ランダム順：部分の中だけを入れ替えます。
      await page.open('?paper=S3#home');
      await page.locator('input[value=random]').check();
      await page.open('?paper=S3#practice/reading');
      const seq = await page.evaluate(() => state.drafts.reading.seq);
      assert.equal(seq.length, 28);
      assert.ok(seq.slice(0, 10).every((n) => n >= 31 && n <= 40) && seq.some((n, i) => i && n < seq[i - 1]), String(seq));

      // 前の版の履歴を引き継ぎます。
      await page.evaluate(() => {
        localStorage.setItem('hsk3-sample-S2-v1', JSON.stringify({ history: [{ id: '1', date: 1765000000000, mode: 'listen', kind: 'exam', sequence: [1, 2, 3], answers: { 1: 'B', 2: 'Z' }, checked: {}, written: {} }] }));
        localStorage.removeItem('hsk3-sample-S2-v2');
      });
      await page.open('?paper=S2#home');
      assert.match(await page.locator('.history li').textContent(), /模擬試験・リスニング1 \/ 3問 正解/);
    });
  } finally { await browser.close(); }
});

test('browser: the vocabulary site links to the exam for the chosen level', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto('file://' + ROOT + '/index.html');
    assert.equal(await page.getAttribute('[data-exam-link]', 'href'), 'exam/index.html?paper=S1#home');
    await page.locator('.levels button').nth(6).click();
    assert.equal(await page.getAttribute('[data-exam-link]', 'href'), 'exam/index.html?paper=S79#home');
  } finally { await browser.close(); }
});

test('browser: no sideways scrolling at phone, tablet and desktop widths', async () => {
  const browser = await launch();
  try {
    for (const width of [320, 390, 768, 1280]) await visit(browser, FILE, async (page) => {
      for (const url of ['', '?paper=S4#home', '?paper=S1#practice/L1', '?paper=S2#practice/W1', '?paper=S5#practice/R2', '?paper=S6#practice/R2', '?paper=S79#practice/R2', '?paper=S79#practice/P1', '?paper=K5#practice/P3', '?paper=S3#exam']) {
        await page.open(url);
        if (url.endsWith('#exam')) await page.locator('.setup .big').click();
        const wide = await page.evaluate(() => {
          document.querySelectorAll('details').forEach((d) => { d.open = true; });
          document.body.style.overflowX = 'visible';
          return document.documentElement.scrollWidth - document.documentElement.clientWidth;
        });
        assert.ok(wide <= 0, `${width}px ${url}: ${wide}px`);
      }
    }, { viewport: { width, height: 800 } });
  } finally { await browser.close(); }
});
