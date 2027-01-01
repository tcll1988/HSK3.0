/* 単語マップ。語彙・音声・学習記録は一覧と共通。画面の選択だけを級ごとに保持。 */
(function () {
  "use strict";

  var S = window.HSK_SYLLABUS;
  var MODES = [["scene", "文を作る"], ["theme", "テーマ"], ["pair", "組み合わせ"], ["family", "漢字"]];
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
    var data = ctx.data, memories = {};
    function entry(id) { return ctx.entries.get(id); }
    function label(id) { return data.labels[id] || entry(id).gloss; }
    function memory(n) {
      if (!memories[n]) memories[n] = {
        mode: "scene", hidden: false, indices: { scene: 0, theme: 0, pair: 0 },
        choices: {}, current: {}, char: SEEDS[n], firstId: null, page: 0
      };
      return memories[n];
    }
    function fromWord(word, ch) {
      var state = memory(word.level);
      state.mode = "family";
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

      function familyNav(count) {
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
              var item = button("wm-hit", "", function () { fromWord(word); draw("wm-leaf"); });
              item.append(zh(word.hanzi), py(word.pinyin), el("span", "wm-ja", word.gloss));
              results.appendChild(item);
            });
            if (hits.length > 8) results.appendChild(el("p", "wm-note", hits.length + "語のうち先頭の8語。もう少し入力すると絞り込めます。"));
          });
          body.append(field, results);
        }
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
        var mode = state.mode, isScene = mode === "scene", isFamily = mode === "family";
        root.dataset.map = mode;
        root.classList.toggle("wm-masked", state.hidden);
        hide.textContent = state.hidden ? "答えを見る" : "日本語だけ";
        hide.setAttribute("aria-pressed", String(state.hidden));
        Array.from(modes.children).forEach(function (b) {
          b.setAttribute("aria-pressed", String(b.dataset.mapKind === mode));
        });
        var topic, key = mode;
        if (isFamily) {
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
        if (!ids.includes(selected)) selected = isScene ? topic.core : topic.groups[0][1];
        var pairId = mode === "pair" && selected === topic.core ? topic.groups[0][1] : selected;
        var nodes = [];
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
            var box = row("wm-branch wm-tone-" + i, branch[0]);
            var leaves = el("div", "wm-leaves");
            for (var j = 1; j < branch.length; j++) leaves.appendChild(tile(branch[j], i, j - 1));
            var caption = el("span", "wm-label", branch[0]);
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
        body.append(tree, output, detail, controls);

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
          output.hidden = !isScene && mode !== "pair";
          if (isScene) {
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
          if (!state.hidden) {
            var note = ctx.audioNote(word);
            if (note) detail.appendChild(el("p", "wm-note", note));
            if (isFamily || mode === "theme") {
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
        if (mode === "scene" && !state.hidden) body.appendChild(el("p", "wm-note", "単語をタップすると、発音が聞けて例文も変わります。"));
        if (focusClass) {
          var target = body.querySelector("." + focusClass);
          if (target) target.focus({ preventScroll: true });
        }
      }
      draw();
      return root;
    }

    return { render: render, fromWord: fromWord };
  }

  window.HSK_WORD_MAP = { create: create, sentence: sentence, family: family, characters: characters, topicIds: topicIds };
})();
