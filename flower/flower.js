/* 漢字の花：1つの漢字から、その字を使う単語が花のようにひらくページ。
 * データは data/flowers.js、録音は audio/（js/hsk.js の audioPlaybackSrc で読みます）。
 * 遊びは5つ：咲かす（意味）・ぬる（なかま分け）・つくる（字を組み合わせる）・聞く・話す（声調を書いて録音）。
 * 進みぐあいはこの端末の localStorage「hsk3-flower-v1」だけに残ります。 */
(function () {
  'use strict';
  /* 録音：声はこのページのメモリーの中だけに置き、保存も送信もしない。採点もしない（dorama の口語練習と同じしくみ） */
  const MIC = (() => {
    let stream = null,
      rec = null,
      ctx = null,
      raf = 0,
      job = 0,
      limit = 0;
    const MAX = 8000;
    const can = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    const session = (t) => {
      try {
        if (navigator.audioSession) navigator.audioSession.type = t;
      } catch (e) {}
    };
    const release = () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      session('auto');
    };
    function meter(show) {
      try {
        const C = window.AudioContext || window.webkitAudioContext;
        ctx = new C();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const n = ctx.createAnalyser();
        n.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(n);
        const d = new Uint8Array(n.fftSize);
        const step = () => {
          n.getByteTimeDomainData(d);
          let s = 0;
          for (const v of d) s += (v - 128) * (v - 128);
          show(Math.min(1, (Math.sqrt(s / d.length) / 128) * 6));
          raf = requestAnimationFrame(step);
        };
        step();
      } catch (e) {}
    }
    function calm() {
      cancelAnimationFrame(raf);
      clearTimeout(limit);
      if (ctx) ctx.close().catch(() => {});
      ctx = null;
    }
    async function start(show, over) {
      const j = ++job;
      calm();
      session('play-and-record');
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
      });
      if (j !== job) {
        s.getTracks().forEach((t) => t.stop());
        throw new DOMException('', 'AbortError');
      }
      stream = s;
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(
        (t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t),
      );
      const r = (rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)),
        got = [];
      r.ondataavailable = (e) => {
        if (e.data && e.data.size) got.push(e.data);
      };
      r.done = new Promise((ok) => {
        r.onstop = () => ok(new Blob(got, { type: r.mimeType || type || 'audio/webm' }));
        r.onerror = () => ok(new Blob([]));
      });
      r.start();
      meter(show);
      limit = setTimeout(over, MAX);
    }
    async function finish() {
      const r = rec,
        j = job;
      rec = null;
      calm();
      if (!r) return null;
      if (r.state !== 'inactive') r.stop();
      const b = await r.done;
      release();
      const o = b.size ? await tidy(b) : { url: '', quiet: true };
      if (j !== job) {
        if (o.url) URL.revokeObjectURL(o.url);
        return null;
      }
      return o;
    }
    function cancel() {
      job++;
      calm();
      const r = rec;
      rec = null;
      if (r) {
        r.ondataavailable = null;
        try {
          if (r.state !== 'inactive') r.stop();
        } catch (e) {}
      }
      release();
    }
    // 前後の無音を切り、大きさをそろえて、どのブラウザーでも鳴る WAV にする
    async function tidy(b) {
      try {
        const O = window.OfflineAudioContext || window.webkitOfflineAudioContext,
          raw = await b.arrayBuffer(),
          c = new O(1, 1, 44100);
        const a = await new Promise((ok, ng) => {
          const p = c.decodeAudioData(raw, ok, ng);
          if (p && p.catch) p.catch(ng);
        });
        return cut(a.getChannelData(0), a.sampleRate);
      } catch (e) {
        return { url: URL.createObjectURL(b), quiet: false };
      }
    }
    function cut(d, hz) {
      const w = Math.round(hz * 0.02),
        R = [];
      let top = 0,
        peak = 0;
      for (let i = 0; i + w <= d.length; i += w) {
        let s = 0;
        for (let k = i; k < i + w; k++) s += d[k] * d[k];
        const v = Math.sqrt(s / w);
        R.push(v);
        if (v > top) top = v;
      }
      if (top < 0.006) return { url: '', quiet: true };
      const t = Math.max(top * 0.08, 0.003);
      let a = R.findIndex((v) => v > t),
        z = R.length - 1;
      while (z > a && R[z] <= t) z--;
      const from = Math.max(0, a * w - Math.round(hz * 0.15)),
        to = Math.min(d.length, (z + 1) * w + Math.round(hz * 0.25));
      for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(d[i]));
      const g = Math.min(10, 0.8 / peak),
        n = to - from,
        v = new DataView(new ArrayBuffer(44 + n * 2)),
        s = (p, x) => {
          for (let i = 0; i < x.length; i++) v.setUint8(p + i, x.charCodeAt(i));
        };
      s(0, 'RIFF');
      v.setUint32(4, 36 + n * 2, true);
      s(8, 'WAVEfmt ');
      v.setUint32(16, 16, true);
      v.setUint16(20, 1, true);
      v.setUint16(22, 1, true);
      v.setUint32(24, hz, true);
      v.setUint32(28, hz * 2, true);
      v.setUint16(32, 2, true);
      v.setUint16(34, 16, true);
      s(36, 'data');
      v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[from + i] * g)) * 32767, true);
      return { url: URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' })), quiet: false, sec: n / hz };
    }
    return { can, start, finish, cancel, cut };
  })();

  const $ = (s, e = document) => e.querySelector(s),
    $$ = (s, e = document) => [...e.querySelectorAll(s)];
  const app = $('#app'),
    map = $('#map'),
    cam = $('#cam'),
    panel = $('#panel'),
    box = $('#box'),
    head = $('header'),
    bar = $('.fl-bar'),
    ghost = $('#ghost');
  /* ── どの漢字の花か ── ?c=电 のように選ぶ */
  const LIST = window.HSK_FLOWERS,
    F = LIST.find((f) => f.ch === new URLSearchParams(location.search).get('c')) || LIST[0],
    CH = F.ch;
  const WORDS = F.words.map((d) => ({ ...d, w: d.hanzi })),
    GROUPS = Object.fromEntries(F.groups.map((g) => [g.key, g])),
    ALL = WORDS.length;
  const HUB = { p: [195, 278], l: [380, 276] },
    WORLD = { p: [390, 582], l: [760, 576] };
  const by = Object.fromEntries(WORDS.map((d) => [d.w, d])),
    zh = (s) => `<span lang="zh-Hans">${s}</span>`,
    short = (d) => d.a || d.ja.split('、')[0],
    name = (d) => `${zh(d.w)} ${d.py.join('')}`;
  // { } の中は中国語。中国の字形で出す
  const mix = (s) => s.replace(/\{([^}]+)\}/g, (m, a) => zh(a));
  const shuffle = (a) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const calm = window.matchMedia ? matchMedia('(prefers-reduced-motion:reduce)') : { matches: false };

  /* ── 記録 ── done：1＝一回で当てた、2＝もう一回で当てた。st：ぬった・つくった・聞いた・話した */
  const KEY = 'hsk3-flower-v1';
  const store = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) {
      return {};
    }
  };
  const clean = (o, ok) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => by[k] && ok.includes(v)));
  let done = {},
    st = { paint: {}, make: {}, ear: 0, say: {} };
  {
    const o = store()[CH] || {};
    done = clean(o.done, [1, 2]);
    for (const k of ['paint', 'make', 'say']) st[k] = clean(o[k], [1]);
    st.ear = o.ear ? 1 : 0;
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...store(), [CH]: { done, ...st } }));
    } catch (e) {}
  };
  const count = (o) => Object.keys(o).length,
    left = () => WORDS.filter((d) => !done[d.w]);

  /* ── ことば ── */
  const pool = (a) => {
    let q = [];
    return () => {
      if (!q.length) q = shuffle(a);
      return q.pop();
    };
  };
  const first = pool([
    'すごい！一回で正解！',
    'さすが！',
    'お見事！',
    'ばっちり！',
    'いいね、その調子！',
    '冴えてる！',
    '完璧！',
    'いい勘してる！',
    '文句なし！',
    'センスある！',
    '最高！',
    'ナイス！',
  ]);
  const cheer = pool([
    'そのとおり！',
    'さすが！',
    'お見事！',
    'ばっちり！',
    'いいね！',
    '冴えてる！',
    '完璧！',
    '文句なし！',
    'センスある！',
    '最高！',
    'ナイス！',
    'すてき！',
  ]);
  const again2 = pool(['もう忘れないね！', 'よく気づいた！', 'ねばり勝ち！', 'いい粘り！これで覚えた。']);

  /* ── 花の形 ── はじめは白い花。ぬると、組ごとの形になる（[花びらの数, 形]） */
  const PETAL = {
    white: [6, 'M-12-22C-23-34-17-52 0-52C17-52 23-34 12-22Z'],
    gear: [8, 'M-7-24L-10-46Q-10-52-4-52H4Q10-52 10-46L7-24Z'],
    propeller: [5, 'M-9-22C-29-36-23-55 2-54C21-52 19-36 12-22Z'],
    star: [5, 'M-20-22C-20-38-9-47 0-56C9-47 20-38 20-22Z'],
    sakura: [5, 'M-11-22C-30-34-24-54-8-56L0-48L8-56C24-54 30-34 11-22Z'],
    square: [4, 'M-19-22L-21-50Q-21-54-17-54H17Q21-54 21-50L19-22Z'],
    spark: [9, 'M-8-24L-5-44L1-41L5-57L10-24Z'],
  };
  const petals = (shape, c) => {
    const [n, d] = PETAL[shape];
    return Array.from(
      { length: n },
      (_, i) => `<path class="${c}" style="--a:${(i * 360) / n}deg;--d:${i * 28}ms" d="${d}"/>`,
    ).join('');
  };
  const icon = (shape) => {
    const [n, d] = PETAL[shape];
    return `<svg viewBox="-58 -58 116 116" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<path d="${d}" fill="#fff" transform="rotate(${(i * 360) / n})"/>`).join('')}<circle r="27" fill="none" stroke="#fff" stroke-width="7"/></svg>`;
  };
  const sepals = Array.from(
    { length: 6 },
    (_, i) => `<path class="sepal" d="M-13-28Q-8-38 0-45Q8-38 13-28Z" transform="rotate(${i * 60 + 30})"/>`,
  ).join('');
  const fly =
    '<g class="bf"><path class="wing" d="M0 2C-6-16-24-18-22-6C-21 1-10 4 0 2C-10 4-18 9-14 15C-9 19-1 12 0 2Z"/><path class="wing b" d="M0 2C6-16 24-18 22-6C21 1 10 4 0 2C10 4 18 9 14 15C9 19 1 12 0 2Z"/><ellipse cy="3" rx="2.2" ry="9"/></g>';

  /* ── ゆれ ── 花と真ん中の字は、ばねでつながっている */
  const OFF = {};
  for (const w of [...WORDS.map((d) => d.w), 'hub']) OFF[w] = { x: 0, y: 0, vx: 0, vy: 0, hold: false };
  let ori = '',
    parts = {},
    view = { x: 0, y: 0, s: 1 },
    swingRaf = 0,
    last = 0;
  const pos = (w) => {
    if (w === 'hub') return [HUB[ori][0] + OFF.hub.x, HUB[ori][1] + OFF.hub.y];
    const d = by[w],
      b = d[ori],
      o = OFF[w],
      f = d.from ? OFF[d.from] : { x: 0, y: 0 };
    return [b[0] + o.x + OFF.hub.x * 0.35 + f.x * 0.6, b[1] + o.y + OFF.hub.y * 0.35 + f.y * 0.6];
  };
  const f1 = (n) => Math.round(n * 10) / 10;
  function place() {
    parts.hub.setAttribute('transform', `translate(${pos('hub').map(f1)})`);
    for (const d of WORDS) {
      const q = parts[d.w],
        a = pos(d.from || 'hub'),
        b = pos(d.w),
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        h = d.from ? by[d.from][ori] : HUB[ori],
        k = ((d[ori][0] - h[0]) * (d[ori][1] < h[1] ? 1 : -1) >= 0 ? 1 : -1) * 0.12;
      const c1 = [a[0] + dx * 0.35 + dy * k, a[1] + dy * 0.35 - dx * k],
        c2 = [a[0] + dx * 0.72 + dy * k, a[1] + dy * 0.72 - dx * k],
        t = 0.55,
        at = (i) => (1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * c1[i] + 3 * (1 - t) * t * t * c2[i] + t ** 3 * b[i];
      q.node.setAttribute('transform', `translate(${b.map(f1)})`);
      q.top.setAttribute('transform', `translate(${b.map(f1)})`);
      q.stem.setAttribute('d', `M${a.map(f1)}C${c1.map(f1)} ${c2.map(f1)} ${b.map(f1)}`);
      if (q.leaf)
        q.leaf.setAttribute(
          'transform',
          `translate(${f1(at(0))} ${f1(at(1))}) rotate(${Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90 + (dx > 0 ? 22 : -40))})`,
        );
    }
  }
  const wake = () => {
    if (!swingRaf) {
      last = 0;
      swingRaf = requestAnimationFrame(swing);
    }
  };
  function swing(t) {
    const dt = last ? Math.min(0.05, Math.max(0, t - last) / 1000) : 0.016;
    last = t;
    let busy = false;
    for (const w in OFF) {
      const o = OFF[w];
      if (o.hold) {
        busy = true;
        continue;
      }
      if (calm.matches) {
        o.x = o.y = o.vx = o.vy = 0;
        continue;
      }
      for (let n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; n > 0; n--) {
        o.vx += (-190 * o.x - 7 * o.vx) * h;
        o.vy += (-190 * o.y - 7 * o.vy) * h;
        o.x += o.vx * h;
        o.y += o.vy * h;
      }
      if (Math.abs(o.x) + Math.abs(o.y) > 0.15 || Math.abs(o.vx) + Math.abs(o.vy) > 3) busy = true;
      else o.x = o.y = o.vx = o.vy = 0;
    }
    place();
    swingRaf = busy ? requestAnimationFrame(swing) : 0;
  }
  const kick = (w, vx, vy) => {
    if (calm.matches) return;
    OFF[w].vx += vx;
    OFF[w].vy += vy;
    wake();
  };
  const jump = (w) => kick(w, (Math.random() - 0.5) * 300, -420);
  const wave = () =>
    WORDS.forEach((d, i) =>
      setTimeout(() => {
        const x = d[ori][0] - HUB[ori][0],
          y = d[ori][1] - HUB[ori][1],
          l = Math.hypot(x, y);
        kick(d.w, (x / l) * 380, (y / l) * 380);
      }, i * 45),
    );

  function draw(o) {
    if (o === ori) return;
    ori = o;
    const [w, h] = WORLD[o],
      L = (r, s) =>
        `<path class="big" d="M0 0C60-70 60-190 0-280C-60-190-60-70 0 0Z" transform="translate(${w * 0.5} ${h * 0.5}) rotate(${r}) scale(${s})"/>`;
    const leaves = L(-52, 1.5) + L(48, 1.55) + L(-128, 1.5) + L(132, 1.5) + L(-92, 1.35) + L(90, 1.4);
    let stems = '',
      nodes = '',
      tops = '';
    for (const d of WORDS) {
      const a = d.from ? by[d.from][o] : HUB[o],
        b = d[o],
        tw = d.tag.length * 15.5 + 12;
      stems +=
        `<path class="stem" data-w="${d.w}"/>` +
        (Math.hypot(b[0] - a[0], b[1] - a[1]) > 150
          ? `<path class="leaf" data-w="${d.w}" d="M0 0C12-6 15-22 9-32C-1-26-6-12 0 0Z"/>`
          : '');
      nodes += `<g class="node ${d.g}" data-w="${d.w}" role="button" tabindex="0"><circle class="hit" r="54"/><g class="bloom"><g class="petals">${sepals}${petals('white', 'wt')}${petals(GROUPS[d.g].shape, 'pt')}</g><circle class="throat" r="39"/><circle class="core" r="36"/><circle class="ring" r="41"/><text class="py${d.py.join('').length > 10 ? ' long' : ''}" y="-10">${d.py.join('')}</text><text class="hz zh${d.w.length > 2 ? ' three' : ''}" lang="zh-Hans" y="8">${d.w}</text></g></g>`;
      tops += `<g class="top" data-w="${d.w}"><g class="tag"><rect x="${-tw / 2}" y="40" width="${tw}" height="22"/><text y="56.5">${d.tag}</text></g>${fly}</g>`;
    }
    const labels = Object.entries(GROUPS)
      .map(([k, g]) => `<text class="branch ${k}" data-g="${k}" x="${g[o][0]}" y="${g[o][1]}">${g.name}</text>`)
      .join('');
    const dust = Array.from({ length: 24 }, (_, i) => {
      const a = (i * Math.PI) / 12,
        r = i % 2 ? 62 : 67,
        p = (n) => `${f1(n * Math.cos(a))} ${f1(n * Math.sin(a))}`;
      return `<path d="M${p(48)}L${p(r)}"/><circle class="pollen" cx="${f1(r * Math.cos(a))}" cy="${f1(r * Math.sin(a))}" r="3.4"/>`;
    }).join('');
    cam.innerHTML = `${leaves}${stems}${labels}<g class="hub">${dust}<circle r="50"/><text class="ji zh" lang="zh-Hans" y="${F.jp === CH ? 20 : 14}">${CH}</text>${F.jp === CH ? '' : `<text class="eq" y="35">＝ ${F.jp}</text>`}</g>${nodes}${tops}`;
    parts = { hub: $('.hub', cam) };
    for (const d of WORDS) {
      const q = (s) => $(`.${s}[data-w="${d.w}"]`, cam);
      parts[d.w] = { node: q('node'), top: q('top'), stem: q('stem'), leaf: q('leaf') };
    }
    place();
    paint(); // 画面の向きを変えたときも、咲いた花はそのまま
  }

  /* ── いまの場面 ── map 全体 / ask 意味 / nuru / tsuku / kiku / say */
  let mode = 'map',
    cur = '',
    miss = 0,
    game = null,
    color = '',
    T = null,
    V = null;
  const isOpen = (w) =>
    mode === 'tsuku'
      ? !!st.make[w]
      : mode === 'nuru' || mode === 'kiku' || mode === 'say'
        ? true
        : mode === 'ask' && w === cur
          ? !!done[w]
          : !!(done[w] || st.paint[w]);
  const isCol = (w) => mode === 'tsuku' || !!st.paint[w];
  function paint() {
    for (const d of WORDS) {
      const q = parts[d.w],
        o = isOpen(d.w),
        blank = mode === 'tsuku' && !o,
        c = q.node.classList;
      c.toggle('open', o);
      c.toggle('col', o && isCol(d.w));
      c.toggle('sel', (mode === 'ask' || mode === 'tsuku' || mode === 'say') && cur === d.w);
      $('.hz', q.node).textContent = blank ? '?' : d.w;
      q.top.classList.toggle('tagged', o || blank);
      q.top.classList.toggle('said', o && !!st.say[d.w] && mode !== 'kiku' && mode !== 'tsuku');
      q.stem.classList.toggle('grown', o);
      if (q.leaf) q.leaf.classList.toggle('grown', o);
      q.node.setAttribute(
        'aria-label',
        mode === 'kiku'
          ? d.w
          : blank
            ? `${d.tag}、まだ作っていない`
            : o
              ? `${d.w} ${d.py.join('')} ${d.ja}`
              : `${d.w}、つぼみ`,
      );
    }
    for (const b of $$('.branch', cam))
      b.classList.toggle(
        'on',
        WORDS.some((d) => d.g === b.dataset.g && isOpen(d.w) && isCol(d.w)),
      );
    app.classList.toggle('listen', mode === 'kiku');
    app.classList.toggle('ask', mode !== 'map');
  }
  const title = (a, b) => {
    $('#h1').innerHTML = mix(a);
    $('#lead').innerHTML = mix(b);
  };

  /* カメラ：紙にかくれない場所に、地図の全体か、選んだ花と真ん中を入れる */
  function look() {
    const W = app.clientWidth || 390,
      H = app.clientHeight || 700,
      side = getComputedStyle(panel).left !== '0px' && W >= 760 && W > H;
    const pr = panel.getBoundingClientRect(),
      hb = (mode === 'map' || side ? head : bar).offsetHeight || 0;
    const f = { x: 0, y: hb, w: side ? W - pr.width : W, h: (side ? H : H - pr.height) - hb };
    draw((side ? (W - pr.width) / (H - 100) > 0.95 : W / H > 0.8) ? 'l' : 'p');
    let b = [0, 0, ...WORLD[ori]],
      max = 1.7;
    if ((mode === 'ask' || mode === 'say' || mode === 'tsuku') && cur && !side) {
      const a = by[cur],
        p = a[ori],
        c = a.from ? by[a.from][ori] : HUB[ori],
        m = 66;
      b = [
        Math.min(p[0], c[0]) - m,
        Math.min(p[1], c[1]) - m,
        Math.max(p[0], c[0]) + m,
        Math.max(p[1], c[1]) + m + 12,
      ];
      max = 1.3;
    }
    const s = Math.max(0.2, Math.min(max, (f.w - 8) / (b[2] - b[0]), (f.h - 8) / (b[3] - b[1]))),
      x = f.x + f.w / 2 - (s * (b[0] + b[2])) / 2,
      y = f.y + f.h / 2 - (s * (b[1] + b[3])) / 2;
    view = { x, y, s };
    cam.style.transform = `translate(${f1(x)}px,${f1(y)}px) scale(${s.toFixed(3)})`;
  }
  // 画面の点にいちばん近い花
  function near(x, y) {
    let best = '',
      m = 1e9;
    for (const d of WORDS) {
      const p = pos(d.w),
        l = Math.hypot(view.x + view.s * p[0] - x, view.y + view.s * p[1] - y);
      if (l < m) {
        m = l;
        best = d.w;
      }
    }
    return m < 58 * view.s + 14 ? best : '';
  }

  /* ── 音 ── */
  const au = new Audio();
  au.preload = 'auto'; /* 速さと文字の大きさは、サイトの「設定」に合わせる */
  let speed = 1;
  try {
    const p = JSON.parse(localStorage.getItem('hsk3-study-preferences-v1')) || {};
    if (p.speed >= 0.5 && p.speed <= 2) speed = p.speed;
    if (p.fontScale >= 0.9 && p.fontScale <= 1.4 && p.fontScale !== 1)
      document.documentElement.style.fontSize = p.fontScale * 100 + '%';
  } catch (e) {}
  let raf = 0,
    shown = '';
  function hush() {
    au.pause();
    cancelAnimationFrame(raf);
    $$('.sing').forEach((e) => e.classList.remove('sing'));
    $$('.cell', box).forEach((e) => e.style.setProperty('--s', '0%'));
  }
  const start = (quiet) => {
    const go = au.play();
    if (go && go.catch)
      go.catch((e) => {
        if (e && e.name === 'AbortError') return;
        hush();
        const m = $('#say');
        if (m && !quiet) m.textContent = '音が出ないときは、もう一度押してください。';
      });
  };
  function play(w) {
    const d = by[w];
    hush();
    au.src = '../' + window.HSK.audioPlaybackSrc(d);
    au.defaultPlaybackRate = au.playbackRate = speed;
    if (mode !== 'kiku') parts[w].node.classList.add('sing');
    start();
    const tick = () => {
      if (shown === w) {
        const c = $$('.cell', box),
          r = Math.max(0, Math.min(1, (au.currentTime - d.at[0]) / (d.at[1] - d.at[0]))) * c.length;
        c.forEach((e, i) => e.style.setProperty('--s', Math.max(0, Math.min(1, r - i)) * 100 + '%'));
      }
      if (!au.paused && !au.ended) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function playOwn(quiet) {
    if (!V || !V.url) return;
    hush();
    au.src = V.url;
    au.defaultPlaybackRate = au.playbackRate = 1;
    start(quiet);
  }
  au.addEventListener('ended', hush);

  /* 声調の線（五本の細い線は、上から 5・4・3・2・1 の高さ） */
  const TONE = {
    53: 'M12 10C26 10 36 26 48 50',
    55: 'M12 10H48',
    35: 'M12 50C26 50 38 30 48 10',
    21: 'M12 70C20 86 30 90 48 90',
    214: 'M10 70C16 90 24 90 28 90C38 90 44 50 50 30',
    51: 'M12 10C26 10 36 50 48 90',
  };
  const cells = (d, ink) =>
    [...d.w]
      .map(
        (c, i) =>
          `<span class="cell" data-t="${d.tone[i]}"><svg viewBox="0 0 60 100" preserveAspectRatio="none" aria-hidden="true"><path class="staff" d="M0 10H60M0 30H60M0 50H60M0 70H60M0 90H60"/><path class="tone" d="${TONE[d.tone[i]]}"/>${ink ? '<path class="ink" d=""/>' : ''}</svg><i>${d.py[i]}</i><b>${c}</b></span>`,
      )
      .join('');
  const TRI = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 1L13 7L2 13Z"/></svg>',
    DOT = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6"/></svg>';

  let kb = false;
  addEventListener('keydown', () => (kb = true), true);
  addEventListener('pointerdown', () => (kb = false), true);
  const on = (id, f) => {
    const e = $('#' + id);
    if (e) e.onclick = f;
  };
  const BACK = '<button class="back" id="back">全体</button>';
  function show(html, g = '', w = '') {
    box.innerHTML = html;
    box.className = g;
    shown = w;
    panel.scrollTop = 0;
    look();
    paint();
    on('back', home);
    if (kb) $('.pick,#next,.step.main,#ear,.tile,.pot,#again', box)?.focus();
  }
  function leave() {
    hush();
    MIC.cancel();
    if (V && V.url) URL.revokeObjectURL(V.url);
    V = null;
    T = null;
  }
  function home() {
    leave();
    overview();
  }

  /* ── 全体：五つの遊び ── */
  const STEPS = [
    {
      k: 'saku',
      t: '咲かす',
      d: '意味を当てる',
      lead: 'つぼみの意味を当てると、花が咲きます。',
      fin: 'ぜんぶ咲いた！',
    },
    { k: 'nuru', t: 'ぬる', d: F.sort, lead: F.lead, fin: '色がそろった！' },
    {
      k: 'tsuku',
      t: 'つくる',
      d: '字を運んでことばを作る',
      lead: '字を指で運んで、ことばを作ろう。',
      fin: 'ぜんぶ作れた！',
    },
    { k: 'kiku', t: '聞く', d: '聞こえた花をさがす', lead: '聞こえた花をさがそう。', fin: 'いい耳！' },
    {
      k: 'hanasu',
      t: '話す',
      d: '声調を書いて声に出す',
      lead: '声調を書いて、声に出そう。',
      fin: 'どの花にも、ちょうが来た！',
    },
  ];
  const N = 5,
    prog = (k) =>
      k === 'saku'
        ? [count(done), ALL]
        : k === 'nuru'
          ? [count(st.paint), ALL]
          : k === 'tsuku'
            ? [count(st.make), ALL]
            : k === 'kiku'
              ? [st.ear ? N : 0, N]
              : [count(st.say), ALL];
  const full = (k) => {
    const [a, b] = prog(k);
    return a >= b;
  };
  const START = {
    saku: () => pick(left()[0].w),
    nuru: () => nuru(),
    tsuku: () => tsuku(),
    kiku: () => kiku(),
    hanasu: () => hanasu(),
  };
  function overview(from) {
    mode = 'map';
    cur = '';
    color = '';
    const all = store(),
      other = LIST.find((o) => o !== F && count((all[o.ch] || {}).say || {}) < o.words.length),
      nx = STEPS.find((s) => !full(s.k)),
      f = from && STEPS.find((s) => s.k === from);
    title(
      f ? f.fin : nx ? F.head : 'ぜんぶできた！',
      from === 'saku' && nx
        ? `花は引っぱると鳴ります。つぎは「${nx.t}」。`
        : nx
          ? nx.lead
          : '花も、真ん中の字も、引っぱって遊べます。',
    );
    show(
      `<nav class="steps">${STEPS.map((s) => {
        const [a, b] = prog(s.k);
        return `<button class="step${a >= b ? ' fin' : nx === s ? ' main' : ''}" id="s-${s.k}"><b>${s.t}</b><small>${a >= b ? 'できた' : a + ' / ' + b}</small><span class="wide">${mix(s.d)}</span></button>`;
      }).join(
        '',
      )}</nav>${nx || !other ? '' : `<a class="btn main full gap" href="?c=${encodeURIComponent(other.ch)}">つぎは「${zh(other.ch)}」の花</a>`}`,
    );
    for (const s of STEPS) on('s-' + s.k, () => (full(s.k) ? redo(s) : START[s.k]()));
    if (f) wave();
  }
  function redo(s) {
    const re = s.k === 'saku' ? WORDS.filter((d) => done[d.w] === 2) : [],
      some = re.length && re.length < ALL;
    show(
      `<p class="say">「${s.t}」はもうできています。</p><div class="row"><button class="btn" id="stay">もどる</button><button class="btn main" id="next">${s.k === 'saku' ? 'さいしょから' : 'もう一度'}</button></div>${some ? '<div class="row links"><button class="link" id="some">まちがえた花だけ、つぼみにもどす</button></div>' : ''}`,
    );
    on('stay', () => overview());
    on('some', () => {
      const keep = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !re.some((d) => d.w === k)));
      done = keep(done);
      st.paint = keep(st.paint);
      save();
      START.saku();
    });
    on('next', () => {
      if (s.k === 'saku') {
        done = {};
        st = { paint: {}, make: {}, ear: 0, say: {} };
      } else if (s.k === 'kiku') st.ear = 0;
      else st[{ nuru: 'paint', tsuku: 'make', hanasu: 'say' }[s.k]] = {};
      save();
      START[s.k]();
    });
  }

  /* ── 1 咲かす ── */
  function pick(w) {
    leave();
    cur = w;
    mode = 'ask';
    if (done[w]) {
      opened();
      play(w);
      return;
    }
    miss = 0;
    const d = by[w];
    show(
      `<div class="back-row"><div><p class="q zh" lang="zh-Hans">${d.w}</p><p class="jp">日本の字なら<b>${d.jp}</b></p></div>${BACK}</div>
<p class="say" id="say">どんな意味？</p><div class="picks">${shuffle([short(d), ...d.no])
        .map((o, i) => `<button class="pick" id="pick${i}">${o}</button>`)
        .join('')}</div>`,
      d.g,
    );
    for (const b of $$('.pick', box))
      b.onclick = () => {
        if (b.textContent === short(d)) {
          done[w] = miss ? 2 : 1;
          save();
          opened(miss ? '咲いた！' + again2() : first());
          jump(w);
          play(w);
        } else {
          miss++;
          b.disabled = true;
          $('#say').innerHTML = (miss > 1 ? 'あと一つ！ ' : 'もう一回！ ') + mix(d.h);
          look();
        }
      };
  }
  function opened(msg) {
    const d = by[cur],
      r = left();
    show(
      `<div class="back-row"><p class="say" id="say">${msg || 'もう咲いています。'}</p>${BACK}</div>
<div class="ans"><button class="wd" id="word" lang="zh-Hans" aria-label="${d.w}、音を聞く">${cells(d)}</button><p class="mean">${d.ja.replace('、', '、<wbr>')}<small class="word-level">HSK ${d.lv === 7 ? '7–9' : d.lv}級</small></p></div>
<p class="why">${mix(d.x)}</p><div class="row"><button class="btn" id="again">${TRI}音を聞く</button><button class="btn main" id="next">${r.length ? 'つぎのつぼみ' : 'ぜんぶ咲いた！'}</button></div>`,
      d.g,
      d.w,
    );
    on('word', () => play(d.w));
    on('again', () => play(d.w));
    on('next', () => {
      if (r.length) pick(r[0].w);
      else {
        leave();
        overview('saku');
      }
    });
  }

  /* ── 2 ぬる ── */
  function nuru() {
    leave();
    mode = 'nuru';
    cur = '';
    show(`<div class="back-row"><p class="say fix" id="say">${mix(F.ask) + '<br>下の色を、花まで運ぼう。'}</p>${BACK}</div>
<div class="pots" style="--n:${F.groups.length}">${F.groups.map((g) => `<button class="pot ${g.key}" data-drag data-g="${g.key}" aria-pressed="${color === g.key}">${icon(g.shape)}${g.name}</button>`).join('')}</div>`);
    for (const b of $$('.pot', box))
      b.onclick = () => {
        if (noclick) return;
        color = color === b.dataset.g ? '' : b.dataset.g;
        $$('.pot', box).forEach((e) => e.setAttribute('aria-pressed', e.dataset.g === color));
        $('#say').innerHTML = color
          ? `「${GROUPS[color].name}」の花を、どんどんタップ。`
          : '下の色を、花まで運ぼう。';
      };
  }
  const shake = (w) => {
    const c = parts[w].node.classList;
    c.remove('no');
    void parts[w].node.getBoundingClientRect();
    c.add('no');
  };
  function tint(w, g) {
    const d = by[w],
      m = $('#say');
    if (st.paint[w]) {
      play(w);
      m.innerHTML = `${name(d)}　${d.tag}`;
      return;
    }
    if (!g) {
      m.textContent = 'さきに、下の色を選んでね。';
      return;
    }
    if (d.g !== g) {
      shake(w);
      kick(w, 260, 0);
      m.innerHTML = `もう一回！<br>${zh(d.w)}：${mix(d.k || F.hint.replace('%', d.jp))}`;
      return;
    }
    st.paint[w] = 1;
    save();
    paint();
    jump(w);
    play(w);
    m.innerHTML = `${cheer()} ${name(d)}<br>${mix(d.x)}`;
    if (full('nuru')) {
      show(
        `<div class="back-row"><p class="say fix" id="say">${m.innerHTML}</p></div><button class="btn main full" id="next">色がそろった！</button>`,
      );
      on('next', () => {
        leave();
        overview('nuru');
      });
    }
  }

  /* ── 3 つくる ── */
  const CHARS = [...new Set(WORDS.flatMap((d) => [...d.w]))].filter((c) => c !== CH);
  function tsuku(w) {
    leave();
    mode = 'tsuku';
    const rest = WORDS.filter((d) => !st.make[d.w]);
    if (!rest.length) return overview('tsuku');
    const d = w ? by[w] : shuffle(rest)[0],
      need = [...d.w].filter((c) => c !== CH);
    cur = d.w;
    T = {
      d,
      n: need.length,
      slots: Array(need.length * 2).fill(''),
      tray: shuffle([...need, ...shuffle(CHARS.filter((c) => !need.includes(c))).slice(0, 6 - need.length)]),
      sel: '',
      lock: false,
    };
    build();
  }
  function build(msg) {
    const { d, n } = T,
      slot = (i) =>
        `<button class="slot zh${T.slots[i] ? ' on' : ''}" lang="zh-Hans" data-i="${i}" aria-label="「${CH}」の${i < n ? '前' : '後ろ'}${T.slots[i]}">${T.slots[i]}</button>`,
      r = (i) => Array.from({ length: n }, (_, k) => slot(i + k)).join('');
    show(
      `<div class="back-row"><p class="mean">${d.ja.replace('、', '、<wbr>')}</p>${BACK}</div><p class="say fix2" id="say">${msg || `字を「${zh(CH)}」の前か後ろへ運ぼう。`}</p>
<div class="build">${r(0)}<span class="ji zh" lang="zh-Hans">${CH}</span>${r(n)}</div>
<div class="tray">${T.tray.map((c) => `<button class="tile zh" lang="zh-Hans" data-drag data-c="${c}" aria-pressed="${T.sel === c}"${T.slots.includes(c) || T.lock ? ' disabled' : ''}>${c}</button>`).join('')}</div>
<div class="row links"><button class="link" id="again">音のヒントを聞く</button></div>`,
      d.g,
    );
    on('again', () => play(d.w));
    for (const b of $$('.tile', box))
      b.onclick = () => {
        if (noclick || T.lock) return;
        T.sel = T.sel === b.dataset.c ? '' : b.dataset.c;
        build(T.sel ? '入れる場所をタップ。' : '');
      };
    for (const b of $$('.slot', box))
      b.onclick = () => {
        if (noclick || T.lock) return;
        const i = +b.dataset.i;
        if (T.sel) put(T.sel, i);
        else if (T.slots[i]) {
          T.slots[i] = '';
          build();
        } else build('さきに、下の字を選んでね。');
      };
  }
  function put(c, i) {
    if (!T || T.lock) return;
    const t = T,
      { d, n } = t;
    t.sel = '';
    t.slots = t.slots.map((x) => (x === c ? '' : x));
    t.slots[i] = c;
    if (t.slots.filter(Boolean).length < n) return build('いいね。あと一字！');
    const w = t.slots.slice(0, n).join('') + CH + t.slots.slice(n).join('');
    t.lock = true;
    if (w === d.w) {
      st.make[d.w] = 1;
      save();
      build(`${cheer()} ${name(d)}`);
      jump(d.w);
      play(d.w);
      setTimeout(() => {
        if (T === t) tsuku();
      }, 1700);
      return;
    }
    const same = [...d.w].every((x) => w.includes(x));
    build(
      same
        ? `字は合ってる！「${zh(CH)}」の` + (n > 1 ? '前か後ろか、順番も見よう。' : '前かな、後ろかな？')
        : `もう一回！ ${mix(d.h)}`,
    );
    $('.build', box).classList.add('no');
    const m = $('#say').innerHTML;
    setTimeout(() => {
      if (T !== t) return;
      t.lock = false;
      t.slots.fill('');
      build(m);
    }, 900);
  }

  /* ── 4 聞く ── */
  function kiku() {
    leave();
    mode = 'kiku';
    cur = '';
    game = {
      q: shuffle(WORDS)
        .slice(0, N)
        .map((d) => d.w),
      i: 0,
      ok: 0,
      miss: 0,
    };
    ask(true);
  }
  function ask(now) {
    const g = game;
    show(
      `<div class="back-row"><p class="say" id="say">聞こえたことばの花をタップ　${g.i + 1} / ${N}</p>${BACK}</div><button class="btn main full" id="again">${TRI}音を聞く</button>`,
    );
    on('again', () => play(g.q[g.i]));
    if (now) play(g.q[g.i]);
  }
  function answer(w) {
    const g = game;
    if (!g || g.wait) return;
    if (w !== g.q[g.i]) {
      g.miss++;
      shake(w);
      $('#say').innerHTML = `それは「${zh(w)}」。もう一回！`;
      return;
    }
    if (!g.miss) g.ok++;
    g.wait = true;
    const d = by[w],
      end = g.i === N - 1;
    jump(w);
    show(
      `<div class="back-row"><p class="say" id="say">${g.miss ? again2() : first()}<br>${name(d)}　${d.tag}</p></div><button class="btn main full" id="next">${end ? '結果を見る' : TRI + 'つぎの音'}</button>`,
    );
    on('next', () => {
      hush();
      g.i++;
      g.miss = 0;
      g.wait = false;
      if (!end) return ask(true);
      g.wait = true;
      st.ear = 1;
      save();
      show(
        `<p class="big-t">${g.ok === N ? N + 'つとも、一回で見つけた！' : g.ok ? `${N}つのうち、${g.ok}つを一回で見つけた！` : N + 'つとも、さいごは見つけた！'}</p><div class="row" style="margin-top:12px"><button class="btn" id="ear">もう一度</button><button class="btn main" id="next">つぎへ</button></div>`,
      );
      on('ear', kiku);
      on('next', () => {
        leave();
        overview('kiku');
      });
    });
  }

  /* ── 5 話す ── 声調を指で書く → 声に出す（録音して聞き比べる）→ ちょうが来る */
  const AT = 'hsk3-flower-at';
  function hanasu(w) {
    leave();
    mode = 'say';
    const d = w ? by[w] : WORDS.find((d) => !st.say[d.w]);
    if (!d) return overview('hanasu');
    cur = d.w;
    V = { d, url: '', st: 'idle', off: !MIC.can(), write: true };
    write();
  }
  function write() {
    const { d } = V;
    show(
      `<div class="back-row"><p class="say" id="say">声調の線を、指で書こう。</p>${BACK}</div><div class="voice write" lang="zh-Hans">${cells(d, true)}</div>
<div class="row"><button class="btn" id="again">${TRI}音を聞く</button><button class="btn" id="next">書かないで言う</button></div>`,
      d.g,
      d.w,
    );
    on('again', () => play(d.w));
    on('next', () => speak());
  }
  // 形だけを見る：平ら・上がる・低い・下がって上がる・下がる
  function judge(pts, t) {
    const lv = pts.map((p) => 5 - (p[1] - 10) / 20),
      xs = pts.map((p) => p[0]),
      n = lv.length,
      k = Math.max(1, (n / 6) | 0),
      av = (a) => a.reduce((x, y) => x + y, 0) / a.length,
      s = av(lv.slice(0, k)),
      e = av(lv.slice(-k)),
      lo = Math.min(...lv),
      avg = av(lv),
      size = Math.max(...xs) - Math.min(...xs) + 20 * (Math.max(...lv) - lo);
    if (size < 22) return false;
    return {
      55: () => Math.abs(e - s) < 0.9 && avg >= 3.4,
      35: () => e - s >= 0.9 && s - lo < 0.8,
      21: () => avg <= 2.7 && e - s < 0.6,
      214: () => avg <= 3 && s - lo >= 0.3 && e - lo >= 0.8,
      51: () => s - e >= 1.6 && s >= 3.2,
      53: () => s - e >= 1 && s >= 3.2,
    }[t]();
  }
  const TIP = {
    55: '高いところで、まっすぐ。',
    21: '低いところに、おさえる。',
    214: '低く下げて、さいごに上げる。',
    51: '上から下へ、すとんと。',
    35: '下から上へ。',
    53: '上から下へ。',
  };
  let pen = null;
  const ink = (e) => {
    const r = pen.sv.getBoundingClientRect(),
      x = ((e.clientX - r.left) / (r.width || 1)) * 60,
      y = ((e.clientY - r.top) / (r.height || 1)) * 100;
    pen.pts.push([Math.max(-6, Math.min(66, x)), Math.max(2, Math.min(98, y))]);
    $('.ink', pen.sv).setAttribute(
      'd',
      'M' + pen.pts.map((p) => p.map(f1).join(' ')).join('L') + (pen.pts.length < 2 ? 'h.1' : ''),
    );
  };
  box.addEventListener('pointerdown', (e) => {
    const sv = V && V.write && e.target.closest?.('.write .cell svg');
    if (!sv) return;
    e.preventDefault();
    const c = sv.parentNode;
    if (c.classList.contains('ok')) return;
    c.classList.remove('ng');
    pen = { c, sv, id: e.pointerId, pts: [] };
    try {
      sv.setPointerCapture(e.pointerId);
    } catch (x) {}
    ink(e);
  });
  addEventListener('pointermove', (e) => {
    if (pen && e.pointerId === pen.id) ink(e);
  });
  addEventListener('pointercancel', () => {
    pen = null;
  });
  addEventListener('pointerup', (e) => {
    if (!pen || e.pointerId !== pen.id) return;
    const { c, pts } = pen;
    pen = null;
    if (!V || !V.write) return;
    const t = c.dataset.t,
      ok = judge(pts, t);
    c.classList.add(ok ? 'ok' : 'ng');
    if (!ok) {
      $('#say').textContent = 'もう一回！ ' + TIP[t];
      return;
    }
    if ($$('.write .cell', box).every((x) => x.classList.contains('ok'))) {
      speak('きれいな線！つぎは、声に出そう。');
      play(cur);
    } else $('#say').textContent = cheer() + ' つぎの字も書こう。';
  });

  function speak(msg) {
    const { d, off } = V,
      s = V.st;
    V.write = false;
    const btn =
      s === 'wait'
        ? `<button class="btn main full" disabled>マイクを準備しています…</button>`
        : s === 'rec'
          ? `<button class="btn main full rec" id="stop"><i id="lv"></i>録音中。言い終わったらタップ</button>`
          : s === 'busy'
            ? `<button class="btn main full" disabled>まとめています…</button>`
            : s === 'cmp'
              ? `<div class="row"><button class="btn" id="again">${TRI}お手本</button><button class="btn" id="own">${TRI}自分の声</button></div><div class="row gap"><button class="btn" id="rec">録音し直す</button><button class="btn main" id="good">ちょうを呼ぶ</button></div>`
              : off
                ? `<div class="row"><button class="btn" id="again">${TRI}お手本</button><button class="btn main" id="good">声に出して言えた！</button></div>`
                : `<div class="row"><button class="btn" id="again">${TRI}お手本</button><button class="btn main" id="rec">${DOT}録音する</button></div><div class="row links"><button class="link" id="good">録音しないで言えた</button></div>`;
    show(
      `<div class="back-row"><p class="say" id="say">${msg || (off ? 'お手本を聞いて、声に出そう。' : 'お手本をまねして、声に出そう。')}</p>${BACK}</div><button class="voice full" id="word" lang="zh-Hans" aria-label="${d.w}、お手本を聞く">${cells(d)}</button>${btn}${s === 'idle' && !off ? '<p class="note">録音はこの画面だけ。送信も採点もしません。</p>' : ''}`,
      d.g,
      d.w,
    );
    const model = () => {
      if (V && (V.st === 'idle' || V.st === 'cmp')) play(d.w);
    };
    on('word', model);
    on('again', model);
    on('own', () => playOwn());
    on('rec', record);
    on('stop', stopRec);
    on('good', land);
  }
  async function record() {
    const v = V;
    if (!v || v.st === 'wait' || v.st === 'rec') return;
    hush();
    if (v.url) URL.revokeObjectURL(v.url);
    v.url = '';
    v.st = 'wait';
    speak('マイクを使ってよいか聞かれたら、「許可」を選んでください。');
    // はじめて許可すると、ページが開き直すことがある。その時ここへもどる
    try {
      sessionStorage.setItem(AT, JSON.stringify({ t: Date.now(), w: v.d.w }));
    } catch (e) {}
    try {
      await MIC.start((l) => {
        const e = $('#lv');
        if (e) e.style.setProperty('--lv', l);
      }, stopRec);
      try {
        sessionStorage.removeItem(AT);
      } catch (e) {}
      if (V !== v) {
        MIC.cancel();
        return;
      }
      v.st = 'rec';
      speak('どうぞ！');
    } catch (e) {
      if (V !== v || e.name === 'AbortError') return;
      v.st = 'idle';
      v.off = true;
      speak('ここではマイクが使えません。声に出して言ってみよう。');
    }
  }
  async function stopRec() {
    const v = V;
    if (!v || v.st !== 'rec') return;
    v.st = 'busy';
    speak('　');
    const o = await MIC.finish();
    if (V !== v) return;
    if (!o || o.quiet || !o.url) {
      v.st = 'idle';
      speak('声が小さかったみたい。もう一度どうぞ。');
      return;
    }
    v.url = o.url;
    v.st = 'cmp';
    speak('お手本と自分の声を、聞き比べよう。');
    playOwn(true);
  }
  function land() {
    const d = V.d;
    hush();
    if (V.url) URL.revokeObjectURL(V.url);
    V = null;
    st.say[d.w] = 1;
    save();
    const end = full('hanasu');
    show(
      `<div class="back-row"><p class="say" id="say">${cheer()} ちょうが来た！<br>${name(d)}　${d.tag}</p>${end ? '' : BACK}</div><button class="btn main full" id="next">${end ? 'ぜんぶ言えた！' : 'つぎの花'}</button>`,
      d.g,
    );
    jump(d.w);
    on('next', () => {
      if (end) {
        leave();
        overview('hanasu');
      } else hanasu();
    });
  }

  /* ── 指で運ぶ ── 色や字を、花やマスまで。タップだけでもできる */
  let drag = null,
    noclick = false;
  box.addEventListener('pointerdown', (e) => {
    noclick = false;
    const el = e.target.closest?.('[data-drag]');
    if (!el || el.disabled || e.button) return;
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, lift: e.pointerType === 'touch' ? 38 : 0 };
  });
  const slotAt = (x, y) => {
    let b = null,
      m = 54;
    for (const s of $$('.slot', box)) {
      const r = s.getBoundingClientRect(),
        l = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
      if (l < m) {
        m = l;
        b = s;
      }
    }
    return b;
  };
  const aim = (el) => {
    $$('.aim').forEach((e) => e.classList.remove('aim'));
    if (el) el.classList.add('aim');
  };
  addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { el } = drag;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true;
      const r = el.getBoundingClientRect();
      ghost.innerHTML = el.innerHTML;
      ghost.className = el.className + ' up';
      ghost.lang = el.lang || 'ja';
      drag.w = Math.min(r.width, 84);
      drag.h = Math.min(r.height, 84);
      ghost.style.width = drag.w + 'px';
      ghost.style.height = drag.h + 'px';
      el.classList.add('away');
    }
    const x = e.clientX,
      y = e.clientY - drag.lift;
    ghost.style.transform = `translate(${x - drag.w / 2}px,${y - drag.h / 2}px)`;
    if (mode === 'nuru') {
      const w = near(x, y);
      aim(w && parts[w].node);
    } else if (mode === 'tsuku') aim(slotAt(x, y));
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag;
    drag = null;
    if (!g.on) return;
    noclick = true;
    setTimeout(() => (noclick = false), 60);
    ghost.className = '';
    ghost.innerHTML = '';
    g.el.classList.remove('away');
    aim();
    if (e.type !== 'pointerup') return;
    const x = e.clientX,
      y = e.clientY - g.lift;
    if (mode === 'nuru') {
      const w = near(x, y);
      if (w) tint(w, g.el.dataset.g);
    } else if (mode === 'tsuku') {
      const s = slotAt(x, y);
      if (s) put(g.el.dataset.c, +s.dataset.i);
    }
  };
  addEventListener('pointerup', endDrag);
  addEventListener('pointercancel', endDrag);

  /* ── 花を引っぱる ── はなすと、ゆれて鳴る。真ん中の字は、全体をゆらす */
  let pull = null,
    skip = false;
  map.addEventListener('pointerdown', (e) => {
    skip = false;
    const n = e.target.closest('.node,.hub');
    if (!n || e.button || pull) return;
    pull = { w: n.dataset.w || 'hub', id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
  });
  map.addEventListener('pointermove', (e) => {
    if (!pull || e.pointerId !== pull.id) return;
    const dx = (e.clientX - pull.x) / view.s,
      dy = (e.clientY - pull.y) / view.s,
      l = Math.hypot(dx, dy),
      o = OFF[pull.w];
    if (!pull.on) {
      if (l * view.s < 8) return;
      pull.on = true;
      o.hold = true;
      o.vx = o.vy = 0;
      try {
        map.setPointerCapture(e.pointerId);
      } catch (x) {}
      wake();
    }
    const r = (100 * (1 - Math.exp(-l / 100))) / (l || 1);
    o.x = dx * r;
    o.y = dy * r;
  });
  const letGo = (e) => {
    if (!pull || e.pointerId !== pull.id) return;
    const p = pull;
    pull = null;
    if (!p.on) return;
    skip = true;
    OFF[p.w].hold = false;
    wake();
    if (e.type === 'pointerup' && p.w !== 'hub' && isOpen(p.w) && mode !== 'kiku' && !(V && V.st !== 'idle'))
      play(p.w);
  };
  addEventListener('pointerup', letGo);
  addEventListener('pointercancel', letGo);
  function tapNode(w) {
    if (mode === 'nuru') tint(w, color);
    else if (mode === 'kiku') answer(w);
    else if (mode === 'tsuku') {
      if (st.make[w]) play(w);
      else if (!T || !T.lock) tsuku(w);
    } else if (mode === 'say') hanasu(w);
    else pick(w);
  }
  map.addEventListener('click', (e) => {
    if (skip) {
      skip = false;
      return;
    }
    const n = e.target.closest('.node');
    if (n) tapNode(n.dataset.w);
    else if (e.target.closest('.hub')) wave();
    else if (mode === 'ask') home();
  });
  map.addEventListener('keydown', (e) => {
    const n = e.target.closest('.node');
    if (n && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      tapNode(n.dataset.w);
    }
  });

  /* ── 上の帯：もどる・漢字をえらぶ ── */
  document.title = `「${CH}」の花 | HSK 3.0`;
  map.setAttribute('aria-label', `「${CH}」の単語マップ`);
  $('#tabs').innerHTML = LIST.map(
    (f) =>
      `<a href="?c=${encodeURIComponent(f.ch)}" lang="zh-Hans"${f === F ? ' aria-current="page"' : ''} aria-label="「${f.ch}」の花">${f.ch}</a>`,
  ).join('');
  if (window.ResizeObserver) new ResizeObserver(look).observe(app);
  else addEventListener('resize', look);
  document.fonts?.ready.then(look);
  overview();
  try {
    const a = JSON.parse(sessionStorage.getItem(AT) || 'null');
    sessionStorage.removeItem(AT);
    if (a && by[a.w] && Date.now() - a.t < 120000 && MIC.can()) {
      hanasu(a.w);
      speak('マイクの準備ができました。「録音する」をタップ。');
    }
  } catch (e) {}
})();
