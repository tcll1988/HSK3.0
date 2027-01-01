/* 単語マップ。語彙・音声・学習記録は一覧と共通。画面の選択だけを級ごとに保持。 */
(function () {
  "use strict";

  var S = window.HSK_SYLLABUS;
  var MODES = [["scene", "文を作る"], ["theme", "テーマ"], ["pair", "組み合わせ"], ["family", "漢字"]];
  var L = window.HSK_WORD_LINKS;
  var hasAll = !!(L && window.HSK_WORD_CONTEXTS);
  if (hasAll) MODES.unshift(["all", "全単語"]);
  var SEEDS = ["", "学", "车", "会", "教", "研", "理", "议"];
  function grade(n) { return S.levelText(n) + "級"; }
  function base(entry) { return S.baseWord(entry.hanzi); }
  function characters(entry) { return Array.from(new Set(Array.from(base(entry)).filter(function (ch) { return /[\u3400-\u9fff]/.test(ch); }))); }

  // 「看」など同じ表記の別の読みも必ず語彙 ID で区別する。
  function sentence(topic, picks, labels) {
    var vars = "ABCD";
    function id(i) { return topic.groups[i][picks[i] + 1]; }
    return {
      chunks: topic.chunks.map(function (chunk) {
        return chunk.map(function (token) {
          var i = vars.indexOf(token);
          if (i !== -1) return { id: id(i), branch: i };
          return typeof token === "number" ? { id: token } : { punctuation: token };
        });
      }),
      ja: topic.ja.replace(/[A-D]/g, function (slot) {
        var i = vars.indexOf(slot);
        var forms = topic.translations && topic.translations[slot];
        return forms ? forms[picks[i]] : labels[id(i)];
      })
    };
  }

  // Other levels are explicitly labelled. Put the requested word and level first.
  function family(vocab, level, ch, firstId) {
    var byLevel = new Map();
    S.wordsWithChar(vocab, ch).forEach(function (word) {
      if (!byLevel.has(word.level)) byLevel.set(word.level, []);
      var bucket = byLevel.get(word.level);
      if (word.id === firstId) bucket.unshift(word.id);
      else bucket.push(word.id);
    });
    var groups = [];
    [level, 1, 2, 3, 4, 5, 6, 7].forEach(function (n) {
      var ids = byLevel.get(n);
      if (!ids) return;
      for (var i = 0; i < ids.length; i += 2) groups.push([grade(n)].concat(ids.slice(i, i + 2)));
      byLevel.delete(n);
    });
    return groups;
  }

  function topicIds(topic) {
    var ids = topic.core ? [topic.core] : [];
    topic.groups.forEach(function (g) { ids.push.apply(ids, g.slice(1)); });
    return Array.from(new Set(ids));
  }

  function create(ctx) {
    var el = ctx.ui.el, icon = ctx.ui.icon;
    var data = ctx.data, memories = {}, indexes = {};
    function catalog(n) { return indexes[n] || (indexes[n] = L.index(ctx.vocab, n)); }
    function center(n) {
      var state = memory(n);
      return state.mode === "all" ? state.root : null;
    }
    function entry(id) { return ctx.entries.get(id); }
    function label(id) { return data.labels[id] || entry(id).gloss; }
    function memory(n) {
      if (!memories[n]) memories[n] = {
        mode: hasAll ? "all" : "scene", root: hasAll ? L.starts[n] : 0, theme: "", trail: [],
        hidden: false, indices: { scene: 0, theme: 0, pair: 0 },
        choices: {}, current: {}, char: SEEDS[n], firstId: null, page: 0
      };
      return memories[n];
    }
    function fromWord(word, ch) {
      var state = memory(word.level);
      if (hasAll && !ch) {
        state.mode = "all";
        state.root = state.current.all = word.id;
        state.theme = "";
        state.trail = [];
      } else state.mode = "family";
      state.char = ch || characters(word)[0] || SEEDS[word.level];
      state.page = 0;
      state.firstId = word.id;
      state.current.family = word.id;
      state.hidden = false;
    }

    function button(cls, title, action) {
      var b = el("button", "wm-btn " + cls, title);
      b.type = "button";
      b.addEventListener("click", action);
      return b;
    }
    function row(cls, title) {
      var box = el("div", cls);
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", title);
      return box;
    }
    function zh(text, cls) {
      var node = el("span", cls || "wm-hz", text);
      node.lang = "zh-CN";
      return node;
    }
    function py(text) {
      var node = el("span", "wm-py", text);
      node.lang = "zh-Latn";
      return node;
    }

    // The connectors share the same column centres as the adjacent flex groups.
    // No viewport measurements or redraw listeners are needed on rotation.
    function links(size, upper, twigs) {
      var ns = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("class", twigs ? "wm-twigs" : "wm-limbs");
      for (var i = 0; i < size; i++) {
        var path = document.createElementNS(ns, "path");
        var x = size === 1 ? 50 : i === 0 ? 25 : 75;
        var y = upper ? 0 : 100;
        var end = twigs ? 100 - y : 50;
        var bend = twigs ? 50 : end;
        path.setAttribute("d", "M" + x + " " + y + " C" + x + " " + bend + " 50 " + bend + " 50 " + end);
        path.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(path);
      }
      return svg;
    }

    function render(level, views) {
      var state = memory(level);
      var root = el("section", "panel wm-panel");
      root.appendChild(el("h2", "sr-only", grade(level) + "の単語マップ"));
      var head = el("div", "wm-head");
      head.appendChild(views);
      var hide = button("wm-hide", "", function () {
        state.hidden = !state.hidden;
        draw();
      });
      head.appendChild(hide);
      root.appendChild(head);
      var modes = row("wm-kinds", "マップの種類");
      MODES.forEach(function (item) {
        var b = button("wm-kind", item[1], function () {
          state.mode = item[0];
          draw();
        });
        b.dataset.mapKind = item[0];
        modes.appendChild(b);
      });
      root.appendChild(modes);
      var body = el("div", "wm-body");
      root.appendChild(body);

      function search(all) {
        if (!state.hidden) {
          var field = el("input", "wm-search");
          field.type = "search";
          field.placeholder = grade(level) + "の単語・ピンイン・日本語";
          field.autocomplete = "off";
          field.setAttribute("aria-label", grade(level) + "の単語から探す");
          var results = el("div", "wm-results");
          results.setAttribute("aria-live", "polite");
          field.addEventListener("input", function () {
            var needle = ctx.normalize(field.value);
            results.textContent = "";
            if (!needle) return;
            var hits = ctx.vocab.filter(function (w) {
              return w.level === level && ctx.searchIndex.get(w.id).includes(needle);
            }).sort(function (a, b) { return Number(base(b) === needle) - Number(base(a) === needle); });
            if (!hits.length) results.appendChild(el("p", "wm-note", "この級には見つかりません。"));
            hits.slice(0, 8).forEach(function (word) {
              var item = button("wm-hit", "", function () {
                if (all) move(word.id, "wm-core");
                else { fromWord(word, characters(word)[0]); draw("wm-leaf"); }
              });
              item.append(zh(base(word)), py(word.pinyin), el("span", "wm-ja", word.gloss));
              results.appendChild(item);
            });
            if (hits.length > 8) results.appendChild(el("p", "wm-note", hits.length + "語のうち先頭の8語。もう少し入力すると絞り込めます。"));
          });
          body.append(field, results);
        }
      }
      function move(id, focus, back) {
        var index = catalog(level);
        if (!index.record(id)) return;
        if (!back && state.root !== id) {
          state.trail.push([state.root, state.theme]);
          if (state.trail.length > 30) state.trail.shift();
        }
        if (state.theme && index.record(id).theme !== state.theme) state.theme = "";
        state.mode = "all";
        state.root = state.current.all = id;
        draw(focus || "wm-core");
      }

      function wordNav(index) {
        search(true);
        var list = index.list(state.theme), pos = list.indexOf(state.root);
        var nav = row("wm-pager wm-allnav", "中心の単語を選ぶ");
        var topics = el("select", "wm-filter");
        topics.setAttribute("aria-label", "テーマで中心の単語を絞る");
        [""].concat(Object.keys(L.themes)).forEach(function (key) {
          var count = index.list(key).length;
          if (!count) return;
          var opt = el("option", null, (L.themes[key] || grade(level) + "の全単語") + "（" + count + "語）");
          opt.value = key;
          topics.appendChild(opt);
        });
        topics.value = state.theme;
        topics.addEventListener("change", function () {
          state.theme = topics.value;
          state.trail = [];
          var items = index.list(state.theme);
          move(items.includes(state.root) ? state.root : items[0], "wm-filter", true);
        });
        function step(delta, name, glyph) {
          var cls = delta > 0 ? "wm-next" : "wm-prev";
          var b = button("wm-step " + cls, "", function () { move(list[(pos + delta + list.length) % list.length], cls); });
          b.appendChild(icon(glyph));
          b.setAttribute("aria-label", name);
          b.disabled = list.length === 1;
          return b;
        }
        nav.append(topics, step(-1, "前の中心語", "left"), el("span", "wm-count", (pos + 1) + " / " + list.length), step(1, "次の中心語", "right"));
        body.appendChild(nav);
      }

      function familyNav(count) {
        search(false);
        var nav = row("wm-pager", "同じ漢字の単語");
        function step(direction, title, glyph) {
          var b = button("wm-step", "", function () {
            state.page += direction;
            state.current.family = 0;
            draw(state.page === 0 ? "wm-next" : state.page === count - 1 ? "wm-prev" : direction < 0 ? "wm-prev" : "wm-next");
          });
          b.classList.add(direction < 0 ? "wm-prev" : "wm-next");
          b.appendChild(icon(glyph));
          b.disabled = state.page + direction < 0 || state.page + direction >= count;
          b.setAttribute("aria-label", title);
          return b;
        }
        nav.append(step(-1, "前の単語", "left"), el("span", null, "共通する漢字　" + (state.page + 1) + " / " + count), step(1, "次の単語", "right"));
        body.appendChild(nav);
      }

      function draw(focusClass) {
        ctx.stop();
        body.textContent = "";
        var mode = state.mode, isAll = mode === "all", isScene = mode === "scene", isFamily = mode === "family";
        root.dataset.map = mode;
        if (ctx.onCenter) ctx.onCenter();
        root.classList.remove("wm-solving");
        root.classList.toggle("wm-masked", state.hidden);
        hide.textContent = state.hidden ? "答えを見る" : "日本語だけ";
        hide.setAttribute("aria-pressed", String(state.hidden));
        Array.from(modes.children).forEach(function (b) {
          b.setAttribute("aria-pressed", String(b.dataset.mapKind === mode));
        });
        var topic, key = mode;
        var indexAll = isAll ? catalog(level) : null;
        if (isAll) {
          topic = indexAll.map(state.root);
          wordNav(indexAll);
        } else if (isFamily) {
          var groups = family(ctx.vocab, level, state.char, state.firstId);
          var pages = Math.max(1, Math.ceil(groups.length / 4));
          state.page = Math.min(state.page, pages - 1);
          topic = { groups: groups.slice(state.page * 4, state.page * 4 + 4) };
          familyNav(pages);
        } else {
          var options = data[mode].filter(function (t) { return t.level === level; });
          var index = state.indices[mode];
          key += index;
          topic = options[index];
          if (options.length > 1) {
            var tabs = row("wm-topics", "場面・中心語");
            options.forEach(function (t, i) {
              var tab = button("wm-topic wm-topic-" + i, mode === "pair" && state.hidden ? label(t.core) : t.title, function () {
                state.indices[mode] = i;
                draw("wm-topic-" + i);
              });
              if (mode === "pair" && !state.hidden) tab.lang = "zh-CN";
              tab.setAttribute("aria-pressed", String(i === index));
              tabs.appendChild(tab);
            });
            body.appendChild(tabs);
          }
        }
        var ids = topicIds(topic);
        if (!ids.length) { body.appendChild(el("p", "wm-note", "ほかの漢字を試してみましょう。")); return; }
        var picks = isScene && (state.choices[key] || (state.choices[key] = topic.initial.slice()));
        var selected = state.current[key];
        if (!ids.includes(selected)) selected = isScene || isAll ? topic.core : topic.groups[0][1];
        var pairId = mode === "pair" && selected === topic.core ? topic.groups[0][1] : selected;
        var nodes = [], exercise = null;
        var tree = el("div", "wm-tree");
        tree.setAttribute("role", "group");
        tree.setAttribute("aria-label", isFamily ? "同じ字を使う単語" : state.hidden && mode === "pair" ? label(topic.core) : topic.title);
        var output = el("div", "wm-output");
        output.setAttribute("aria-live", "polite");
        output.setAttribute("aria-atomic", "true");
        var detail = el("div", "wm-detail");
        var controls = el("div", "wm-drills");

        function tile(id, branch, index) {
          var word = entry(id), isCore = branch === -1;
          var b = button(isCore ? "wm-core" : "wm-leaf", "", function () {
            if (exercise) { answer(id); return; }
            if (isScene && !isCore) picks[branch] = index;
            if (mode === "pair" && !isCore) pairId = id;
            state.current[key] = selected = id;
            refresh();
            if (!state.hidden) { ctx.stop(); ctx.play(word); }
          });
          b.dataset.mapWord = id;
          if (!state.hidden) {
            b.dataset.audioRow = word.hanzi;
            b.dataset.audioId = id;
            b.append(py(word.pinyin), zh(base(word)));
            if (word.pinyin.length > 9 || base(word).length > 3) b.classList.add("wm-long");
          }
          var text = el("span", "wm-ja", label(id));
          b.appendChild(text);
          if (!isFamily && word.level !== level) b.appendChild(el("span", "wm-grade", grade(word.level)));
          var check = el("span", "wm-check");
          check.appendChild(icon("check"));
          check.appendChild(el("span", "sr-only", "覚えた"));
          b.appendChild(check);
          nodes.push({ button: b, id: id, branch: branch, index: index });
          return b;
        }

        var pivot = el("div", "wm-pivot");
        if (isFamily) {
          var glyph = el("div", "wm-core wm-glyph");
          glyph.appendChild(zh(state.hidden ? "？" : state.char));
          pivot.appendChild(glyph);
        } else pivot.appendChild(tile(topic.core, -1, 0));
        var split = topic.groups.length > 2 ? 2 : 0;
        function side(start, end, upper) {
          if (end === start) return;
          var strip = el("div", "wm-side" + (upper ? " wm-upper" : ""));
          var stem = links(end - start, upper, false);
          pivot.appendChild(stem);
          for (var i = start; i < end; i++) {
            var branch = topic.groups[i];
            var name = branch[0];
            if (isAll && state.hidden) {
              if (name.includes("〜")) name = "同じ形";
              if (name.includes("「")) name = "同じ漢字";
              if (name.startsWith("声調")) name = "同じ声調";
              if (name.startsWith("ピンイン")) name = "ピンイン";
            }
            var box = row("wm-branch wm-tone-" + i, name);
            var leaves = el("div", "wm-leaves");
            for (var j = 1; j < branch.length; j++) leaves.appendChild(tile(branch[j], i, j - 1));
            var caption = el("span", "wm-label", name);
            if (isAll && name.includes("〜")) caption.lang = "zh-CN";
            var twigs = links(branch.length - 1, upper, true);
            if (upper) box.append(leaves, twigs, caption);
            else box.append(caption, twigs, leaves);
            stem.children[i - start].setAttribute("class", "wm-tone-" + i);
            strip.appendChild(box);
          }
          tree.appendChild(strip);
        }
        side(0, split, true);
        tree.appendChild(pivot);
        side(split, topic.groups.length, false);
        if (isAll) body.append(output, tree, detail, controls);
        else body.append(tree, output, detail, controls);

        function phrase(id, blank) {
          var r = indexAll.record(id);
          var line = el("div", "wm-phrase");
          line.lang = "zh-CN";
          line.append(document.createTextNode(r.left), el("span", blank ? "wm-blank" : "wm-answer", blank ? "？" : r.text), document.createTextNode(r.right));
          return line;
        }

        function showUse() {
          var controls = row("wm-use-tools", "用例の練習");
          output.append(phrase(selected, false), controls);
          if (selected !== topic.core) {
            controls.appendChild(button("wm-jump wm-center", "中心へ", function () { move(selected); }));
          }
          controls.appendChild(button("wm-jump wm-cloze", "穴埋め", function () {
            var order = ids.slice();
            for (var i = order.length - 1; i > 0; i--) {
              var j = Math.floor(Math.random() * (i + 1)), tmp = order[j];
              order[j] = order[i]; order[i] = tmp;
            }
            exercise = { order: order, at: 0, answered: false, misses: new Set() };
            root.classList.add("wm-solving");
            ask();
          }));
        }

        // No new progress store. The regular quizzes below still award coins.
        function ask() {
          ctx.stop();
          exercise.answered = false;
          var id = exercise.order[exercise.at];
          nodes.forEach(function (n) { n.button.setAttribute("aria-pressed", "false"); });
          var clue = el("div", "wm-clue");
          clue.append(phrase(id, true), el("div", "wm-hint", entry(id).gloss));
          output.textContent = "";
          output.append(clue, button("wm-jump wm-exit", "やめる", function () { draw("wm-cloze"); }),
            el("p", "wm-status", (exercise.at + 1) + " / " + ids.length + "　意味に合う語をマップから選ぼう"));
          tree.setAttribute("tabindex", "-1");
          tree.focus({ preventScroll: true });
        }

        function answer(id) {
          if (exercise.answered) return;
          var expected = exercise.order[exercise.at];
          if (id !== expected) {
            exercise.misses.add(expected);
            output.querySelector(".wm-status").textContent = "もう一回！　" + base(entry(id)) + " は「" + label(id) + "」";
            return;
          }
          exercise.answered = true;
          state.current.all = selected = id;
          nodes.forEach(function (n) { n.button.setAttribute("aria-pressed", String(n.id === id)); });
          ctx.stop();
          ctx.play(entry(id));
          var last = ++exercise.at === ids.length;
          var next = button("wm-jump wm-continue", last ? "マップへ" : "次の問題", function () {
            if (last) draw("wm-core");
            else ask();
          });
          var score = "おつかれさま！　初回正解 " + (ids.length - exercise.misses.size) + " / " + ids.length;
          output.textContent = "";
          output.append(phrase(id, false), next, el("p", "wm-status wm-good", last ? score : "正解！　" + entry(id).gloss));
          var note = ctx.audioNote(entry(id));
          if (note) output.appendChild(el("p", "wm-status", note));
          next.focus({ preventScroll: true });
        }

        function example(chunks, ja) {
          if (!state.hidden) {
            var text = el("div", "wm-zh-line"), first = true;
            chunks.forEach(function (part) {
              var section = el("span", "wm-chunk");
              part.forEach(function (token) {
                if (token.punctuation) { section.appendChild(zh(token.punctuation, "wm-stop")); return; }
                var word = entry(token.id);
                var unit = el("span", "wm-unit" + (token.branch == null ? "" : " wm-tone-" + token.branch));
                var sound = word.pinyin;
                if (first && isScene) sound = sound[0].toUpperCase() + sound.slice(1);
                first = false;
                unit.append(py(sound), zh(base(word)));
                section.appendChild(unit);
              });
              text.appendChild(section);
            });
            output.appendChild(text);
          }
          output.appendChild(el("p", "wm-ja wm-translation", ja));
        }

        function refresh() {
          nodes.forEach(function (n) {
            var b = n.button, current = n.id === selected;
            var active = isScene && n.branch !== -1 ? picks[n.branch] === n.index : current;
            b.setAttribute("aria-pressed", String(active));
            b.classList.toggle("wm-learned", ctx.isLearned(n.id));
          });
          output.textContent = "";
          output.hidden = isAll ? state.hidden : !isScene && mode !== "pair";
          if (isAll && !state.hidden) {
            showUse();
          } else if (isScene) {
            var sentenceView = sentence(topic, picks, data.labels);
            example(sentenceView.chunks, sentenceView.ja);
          } else if (mode === "pair") {
            var offset = ids.indexOf(pairId) - 1;
            example([[{ id: topic.core }, { id: pairId, branch: Math.floor(offset / 2) }]], topic.phrases[offset]);
          }
          detail.textContent = "";
          var word = entry(selected);
          var summary = el("div", "wm-selected");
          var info = el("div", "wm-now");
          if (!state.hidden) {
            var play = button("wm-play", "", function () { ctx.play(word); });
            play.setAttribute("aria-label", base(word) + "を聞く");
            play.setAttribute("data-audio", word.hanzi);
            play.setAttribute("data-audio-id", word.id);
            play.appendChild(icon("speaker"));
            play.disabled = !word.audio;
            summary.appendChild(play);
            info.append(zh(base(word)), py(word.pinyin));
          }
          info.appendChild(el("span", "wm-ja", label(selected)));
          summary.appendChild(info);
          var learned = button("wm-known", "", function () {
            ctx.toggleLearned(word);
            refresh();
            detail.querySelector(".wm-known").focus({ preventScroll: true });
          });
          learned.setAttribute("aria-pressed", String(ctx.isLearned(selected)));
          learned.append(icon("check"), el("span", null, "覚えた"));
          summary.appendChild(learned);
          detail.appendChild(summary);
          if (hasAll && word.level === level && !state.hidden) {
            var actions = row("wm-related wm-actions", "マップをたどる");
            if (isAll && state.trail.length) {
              actions.appendChild(button("wm-jump wm-back", "前のマップへ", function () {
                var last = state.trail.pop();
                state.theme = last[1];
                move(last[0], "wm-core", true);
              }));
            }
            if (!isAll) {
              actions.appendChild(button("wm-jump wm-center", "この語を中心に", function () { move(selected); }));
            }
            if (actions.children.length) detail.appendChild(actions);
          }
          if (!state.hidden) {
            var note = ctx.audioNote(word);
            if (note) detail.appendChild(el("p", "wm-note", note));
            if (isAll || isFamily || mode === "theme") {
              if (word.gloss !== label(selected)) detail.appendChild(el("p", "wm-ja wm-note", word.gloss));
              var more = row("wm-related", "同じ字の単語を探す");
              characters(word).forEach(function (ch) {
                if (isFamily && state.char === ch) return;
                var jump = button("wm-jump", "", function () {
                  state.char = ch;
                  state.current.family = state.firstId = word.id;
                  state.page = 0;
                  state.mode = "family";
                  draw("wm-leaf");
                });
                jump.append(zh(ch), document.createTextNode("の付く語"));
                more.appendChild(jump);
              });
              if (more.children.length) detail.appendChild(more);
            }
          }
        }

        refresh();
        // A map may contain earlier words. Never silently substitute unrelated
        // listening questions or pass words of another level to HSK.buildRound.
        var targets = ids.filter(function (id) { return entry(id).level === level; });
        var audible = targets.filter(function (id) { return window.HSK.listenable(entry(id)); });
        if (targets.length) {
          controls.appendChild(button("wm-drill", "意味で練習 · " + targets.length + "問", function () { ctx.practice(targets, "gloss"); }));
          if (audible.length) controls.appendChild(button("wm-drill", "音声で練習 · " + audible.length + "問", function () { ctx.practice(audible, "listen"); }));
          if (targets.length !== ids.length) body.appendChild(el("p", "wm-note", "練習には" + grade(level) + "の単語だけが出ます。"));
        } else body.appendChild(el("p", "wm-note", "このページには" + grade(level) + "の単語がありません。"));
        if (isAll && !state.hidden) body.appendChild(el("p", "wm-note wm-use-note", "語をタップすると用例が変わります。音声と日本語訳は選んだ単語のものです。"));
        if (mode === "scene" && !state.hidden) body.appendChild(el("p", "wm-note", "単語をタップすると、発音が聞けて例文も変わります。"));
        if (focusClass) {
          var target = body.querySelector("." + focusClass);
          if (target) target.focus({ preventScroll: true });
        }
      }
      draw();
      return root;
    }

    return { render: render, fromWord: fromWord, center: center };
  }

  window.HSK_WORD_MAP = { create: create, sentence: sentence, family: family, characters: characters, topicIds: topicIds };
})();
