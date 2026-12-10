/* Rewards and collection for the main study page. */
(function () {
  "use strict";

  const cost = 3;
  const guarantee = 10;
  const rates = { N: 60, R: 27, SR: 10, SSR: 3 };
  const rarities = Object.keys(rates);

  function nonnegative(value, fallback) {
    return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  }

  function property(value, key) {
    return value && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  }

  // Only these classic Chinese-key cards had a deliberate syllabus mapping.
  // Never match the expanded deck by hanzi: 花1/花2 and other homographs differ.
  const legacyCards = new Map([
    ["猫", 119], ["狗", 64], ["鱼", 483], ["鸟", 411], ["水", 192], ["米饭", 125],
    ["苹果", 159], ["茶", 17], ["红色", 355], ["白色", 303], ["妈妈", 114], ["爸爸", 3],
    ["一", 254], ["三", 173], ["太阳", 849], ["月亮", 959], ["书", 190], ["你好", 147],
    ["谢谢", 241], ["兔子", 3155], ["饺子", 90], ["西瓜", 883], ["绿色", 396], ["黄色", 681],
    ["哥哥", 59], ["奶奶", 409], ["十", 184], ["下雨", 227], ["花", 358], ["学校", 250],
    ["朋友", 156], ["老虎", 1455], ["火锅", 2516], ["爷爷", 470], ["彩虹", 3703], ["雪", 251],
    ["飞机", 54], ["手机", 189], ["龙", 2736], ["功夫", 1251], ["月饼", 1908], ["加油", 1342]
  ]);

  function assignedRarity(id) {
    // Stable per-ID mixing; level, word length and difficulty do not affect rarity.
    let mixed = (id ^ 0x9e3779b9) >>> 0;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
    const bucket = ((mixed ^ (mixed >>> 15)) >>> 0) % 10000;
    return bucket < 6000 ? "N" : bucket < 8700 ? "R" : bucket < 9700 ? "SR" : "SSR";
  }

  function randomUnit(random) {
    const value = random();
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(value, 1 - Number.EPSILON)) : 0;
  }

  function createDeck(vocab) {
    const entries = new Map(vocab.map(entry => [entry.id, entry]));
    const illustrations = new Map((window.HSK_GACHA_CARDS || [])
      .filter(([id, emoji, rarity]) => entries.has(id) && typeof emoji === "string" && emoji.length && rarities.includes(rarity))
      .map(([id, emoji, rarity]) => [id, { emoji, rarity }]));
    const cards = [...entries.values()].map(entry => {
      const illustration = illustrations.get(entry.id);
      return {
        entry,
        emoji: illustration ? illustration.emoji : "📘",
        rarity: illustration ? illustration.rarity : assignedRarity(entry.id),
        illustrated: Boolean(illustration)
      };
    });
    const cardsById = new Map(cards.map(card => [card.entry.id, card]));
    const pools = new Map();
    const tiers = new Map();
    for (let level = 1; level <= 7; level += 1) {
      pools.set(level, []);
      tiers.set(level, Object.fromEntries(rarities.map(rarity => [rarity, []])));
    }
    for (const card of cards) {
      if (!pools.has(card.entry.level)) continue;
      pools.get(card.entry.level).push(card);
      tiers.get(card.entry.level)[card.rarity].push(card);
    }

    function load(saved, legacy, today) {
      const current = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : null;
      const owned = {};
      const poolsProgress = {};
      if (current) {
        for (const card of cards) {
          const count = nonnegative(property(current.owned, card.entry.id), 0);
          if (count) owned[card.entry.id] = count;
        }
      } else {
        for (const [key, id] of legacyCards) {
          const count = nonnegative(property(legacy && legacy.owned, key), 0);
          if (count && cardsById.has(id)) owned[id] = count;
        }
      }
      for (const [level] of pools) {
        const past = property(current && current.pools, level);
        const last = past && past.last;
        const id = typeof last === "string" && /^\d+$/.test(last) ? Number(last) : last;
        const card = cardsById.get(id);
        const validLast = owned[id] && card && card.entry.level === level;
        poolsProgress[level] = {
          misses: Math.min(nonnegative(past && past.misses, 0), guarantee - 1),
          last: validLast ? id : null,
          duplicate: Boolean(validLast && owned[id] > 1 && past.duplicate === true)
        };
      }
      const rewardDay = current && current.rewardDay;
      const rewarded = rewardDay === today && Array.isArray(current.rewarded) ? current.rewarded.filter(key => typeof key === "string" && key.length) : [];
      return {
        coins: nonnegative(current ? current.coins : legacy && legacy.coins, 9),
        owned, pools: poolsProgress, rewardDay: today, rewarded: [...new Set(rewarded)]
      };
    }

    function draw(state, level, random = Math.random) {
      const poolLevel = Number(level);
      const all = pools.get(poolLevel);
      if (!state || !Number.isSafeInteger(state.coins) || state.coins < cost || !all || !all.length) return null;
      const progress = property(state.pools, poolLevel);
      if (!progress || !state.owned) return null;
      const misses = Math.min(nonnegative(progress.misses, 0), guarantee - 1);
      const roll = randomUnit(random) * 100;
      const rarity = misses === guarantee - 1 ? (roll < 25 ? "SSR" : "SR") :
        roll < 3 ? "SSR" : roll < 13 ? "SR" : roll < 40 ? "R" : "N";
      const rolled = tiers.get(poolLevel)[rarity];
      // Production levels contain every tier. A small custom deck can still draw.
      const pool = rolled.length ? rolled : all;
      const fresh = pool.filter(card => !state.owned[card.entry.id]);
      // Completing a tier does not reroll the advertised rarity or alter the cost.
      const choices = fresh.length && randomUnit(random) < 0.7 ? fresh : pool;
      const card = choices[Math.floor(randomUnit(random) * choices.length)];
      const id = card.entry.id;
      const count = nonnegative(property(state.owned, id), 0);
      progress.last = id;
      progress.duplicate = count > 0;
      progress.misses = card.rarity === "SR" || card.rarity === "SSR" ? 0 : Math.min(misses + 1, guarantee - 1);
      state.owned[id] = Math.min(count + 1, Number.MAX_SAFE_INTEGER);
      state.coins -= cost - (progress.duplicate ? 1 : 0);
      return card;
    }

    return { cardsForLevel: level => pools.get(Number(level)) || [], getCard: id => cardsById.get(Number(id)), load, draw };
  }

  function reward(state, key, today) {
    if (!state || typeof key !== "string" || !key.length) return false;
    if (state.rewardDay !== today || !Array.isArray(state.rewarded)) {
      state.rewardDay = today;
      state.rewarded = [];
    }
    if (state.rewarded.includes(key)) return false;
    state.rewarded.push(key);
    state.coins = Math.min(nonnegative(state.coins, 9) + 1, Number.MAX_SAFE_INTEGER);
    return true;
  }

  function render(ctx) {
    const { el, level, state, deck } = ctx;
    const pool = deck.cardsForLevel(level);
    const info = state.pools[level];
    const pageSize = 24;
    const normalize = ctx.normalizeSearch || (value => String(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\s]/g, ""));
    const indexed = pool.map(card => ({ card, text: normalize(card.entry.hanzi + " " + card.entry.pinyin + " " + card.entry.gloss) }));
    const views = render.collectionViews || (render.collectionViews = new Map());
    if (!views.has(level)) views.set(level, { ownership: "all", rarity: "all", query: "", page: Math.max(0, Math.floor(pool.findIndex(card => card.entry.id === info.last) / pageSize)) });
    const view = views.get(level);
    let selectedId = info.last;
    const panel = el("section", "panel gacha-panel");
    const heading = el("div", "gacha-heading");
    const title = el("div");
    title.append(el("p", "eyebrow", "HSK " + ctx.levelName), el("h2", null, "単語ガチャ"));
    title.append(el("p", "gacha-intro", "練習して、回して、ことばを集めよう。"));
    const wallet = el("span", "gacha-wallet");
    wallet.setAttribute("data-gacha-coins", "");
    wallet.setAttribute("aria-label", "所持コイン");
    heading.append(title, wallet);
    panel.append(heading);

    const stage = el("div", "gacha-stage");
    const machine = el("div", "gacha-machine");
    const cabinet = el("div", "gacha-cabinet");
    const glass = el("div", "gacha-glass");
    for (let i = 0; i < 7; i += 1) glass.append(el("i", "gacha-capsule"));
    cabinet.append(glass, el("div", "gacha-crank"), el("div", "gacha-chute"));
    cabinet.setAttribute("aria-hidden", "true");
    machine.append(cabinet);
    const pull = el("button", "gacha-pull", "ガチャを回す · 3 コイン");
    pull.type = "button";
    pull.setAttribute("data-gacha-pull", "");
    const message = el("p", "gacha-message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-atomic", "true");
    const pity = el("p", "gacha-pity");
    const practice = el("button", "secondary-button", "練習でコインを集める");
    practice.type = "button";
    practice.addEventListener("click", ctx.practice);
    const rewardHint = el("p", "gacha-reward-hint", "練習で正解すると 1 コイン。同じ問題でもらえるのは 1 日 1 回です。");
    machine.append(pull, message, pity, practice, rewardHint);
    const result = el("div", "gacha-result");
    result.id = "gacha-detail-" + level;
    result.setAttribute("role", "region");
    result.setAttribute("aria-label", "選んだカードの詳細");
    result.tabIndex = -1;
    stage.append(machine, result);
    panel.append(stage);

    const collection = el("section", "gacha-collection");
    const collectionTitle = el("h3", null, "コレクション");
    const collected = el("span", "gacha-collected");
    const collectionHead = el("div", "gacha-collection-head");
    collectionHead.append(collectionTitle, collected);
    const odds = el("p", "gacha-odds", "通常の出現率  " + rarities.map(rarity => `${rarity} ${rates[rarity]}%`).join("  ·  "));
    const grid = el("div", "gacha-grid");
    const collectionHint = el("p", "gacha-collection-hint", "この級の単語を集める図鑑です。獲得したカードで発音と意味を確かめられます。");
    const progress = document.createElement("progress");
    progress.className = "gacha-collection-progress";
    progress.max = pool.length;
    progress.setAttribute("aria-label", "この級のカード獲得数");
    const filters = el("div", "gacha-filters");
    function selectFilter(labelText, hook, options, current) {
      const label = el("label", "gacha-filter");
      label.append(el("span", null, labelText));
      const select = el("select");
      select.setAttribute(hook, "");
      for (const option of options) {
        const item = el("option", null, option[1]);
        item.value = option[0];
        select.append(item);
      }
      select.value = current;
      label.append(select);
      filters.append(label);
      return select;
    }
    const ownership = selectFilter("獲得状態", "data-gacha-ownership", [["all", "すべて"], ["owned", "獲得済み"], ["missing", "未獲得"]], view.ownership);
    const rarity = selectFilter("レア度", "data-gacha-rarity", [["all", "すべてのレア度"]].concat(rarities.map(value => [value, value])), view.rarity);
    const searchLabel = el("label", "gacha-filter gacha-search-field");
    searchLabel.append(el("span", null, "単語を探す"));
    const search = el("input");
    search.type = "search";
    search.placeholder = "中国語・ピンイン・日本語";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.value = view.query;
    search.setAttribute("data-gacha-search", "");
    searchLabel.append(search);
    filters.append(searchLabel);
    const results = el("p", "gacha-results");
    results.setAttribute("data-gacha-results", "");
    results.setAttribute("role", "status");
    results.setAttribute("aria-atomic", "true");
    const inspect = el("button", "secondary-button gacha-inspect", "選んだカードの詳細へ");
    inspect.type = "button";
    inspect.hidden = !selectedId;
    inspect.addEventListener("click", () => result.focus());
    const empty = el("div", "gacha-collection-empty");
    const emptyTitle = el("h4");
    const emptyText = el("p");
    const reset = el("button", "secondary-button", "絞り込みを解除する");
    reset.type = "button";
    empty.append(emptyTitle, emptyText, reset);
    const pages = el("nav", "gacha-pages");
    pages.setAttribute("aria-label", "コレクションのページ");
    const previousPage = el("button", "secondary-button", "前の 24 枚");
    previousPage.type = "button";
    previousPage.setAttribute("data-gacha-page-prev", "");
    const pageStatus = el("span", "gacha-page-status");
    pageStatus.setAttribute("data-gacha-page-status", "");
    const nextPage = el("button", "secondary-button", "次の 24 枚");
    nextPage.type = "button";
    nextPage.setAttribute("data-gacha-page-next", "");
    pages.append(previousPage, pageStatus, nextPage);
    collection.append(collectionHead, progress, collectionHint, odds, filters, results, inspect, empty, grid, pages);
    panel.append(collection);

    function picture(card, className) {
      const illustrated = card.illustrated !== false && card.emoji && card.emoji !== "📘";
      const art = el("span", className + (illustrated ? "" : " gacha-card-stamp"), illustrated ? card.emoji : ({ N: "✦", R: "✧", SR: "✺", SSR: "✵" }[card.rarity]));
      art.setAttribute("aria-hidden", "true");
      return art;
    }

    function showCard(card, note) {
      result.textContent = "";
      result.dataset.rarity = card ? card.rarity : "N";
      if (!card) {
        selectedId = null;
        inspect.hidden = true;
        result.append(el("div", "gacha-empty-capsule"), el("h3", null, "カプセルの中には？"),
          el("p", null, "この級で学ぶ単語が、カードになって出てきます。"));
        return;
      }
      const { entry, rarity } = card;
      const meta = el("div", "gacha-card-meta");
      meta.append(el("span", "gacha-rarity", rarity), el("span", null, note || "所持 " + state.owned[entry.id] + " 枚"));
      selectedId = entry.id;
      inspect.hidden = false;
      const art = picture(card, "gacha-emoji");
      const word = el("h3", "gacha-word", entry.hanzi);
      word.lang = "zh-CN";
      const actions = el("div", "gacha-card-actions");
      const study = el("button", "secondary-button", "この単語を復習する");
      study.type = "button";
      study.setAttribute("data-gacha-review", "");
      study.addEventListener("click", () => ctx.review(entry.id));
      actions.append(ctx.listenButton(entry), study);
      result.append(meta, art, word, el("p", "gacha-pinyin", entry.pinyin), el("p", "gacha-gloss", entry.gloss), actions);
      const audio = ctx.audioNote(entry);
      if (audio) result.append(el("p", "audio-note", audio));
    }

    function updateCollection() {
      const focusedId = grid.contains(document.activeElement) && document.activeElement.dataset.gachaCard;
      const needle = normalize(view.query);
      const filtered = indexed.filter(item => {
        const owned = Boolean(state.owned[item.card.entry.id]);
        return (view.ownership === "all" || (view.ownership === "owned" ? owned : !owned)) &&
          (view.rarity === "all" || item.card.rarity === view.rarity) &&
          (!needle || item.text.includes(needle));
      }).map(item => item.card);
      const ownedCount = pool.reduce((total, card) => total + (state.owned[card.entry.id] ? 1 : 0), 0);
      collected.textContent = "獲得 " + ownedCount.toLocaleString("ja-JP") + " / " + pool.length.toLocaleString("ja-JP") + " 種";
      progress.value = ownedCount;
      progress.setAttribute("aria-valuetext", collected.textContent);
      view.page = Math.min(Math.max(0, view.page), Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
      const start = view.page * pageSize;
      const visible = filtered.slice(start, start + pageSize);
      results.textContent = filtered.length.toLocaleString("ja-JP") + " 件" + (filtered.length ? " · " + (start + 1) + "–" + (start + visible.length) + " 件を表示" : "");
      pageStatus.textContent = filtered.length ? (view.page + 1) + " / " + Math.ceil(filtered.length / pageSize) + " ページ" : "0 件";
      previousPage.disabled = view.page === 0;
      nextPage.disabled = start + pageSize >= filtered.length;
      pages.hidden = filtered.length <= pageSize;
      empty.hidden = filtered.length !== 0;
      if (!filtered.length) {
        const hasQuery = Boolean(needle) || view.rarity !== "all";
        emptyTitle.textContent = hasQuery ? "一致するカードがありません" : view.ownership === "owned" ? "最初の 1 枚を集めよう" : "この級のカードをすべて獲得しました！";
        emptyText.textContent = hasQuery ? "検索語やレア度を変えてみましょう。" : view.ownership === "owned" ? "練習でコインを集めて、上のカプセルを回してみましょう。" : "獲得済みのカードで、発音と意味をもう一度確かめられます。";
        reset.hidden = view.ownership === "all" && view.rarity === "all" && !view.query;
      }
      const fragment = document.createDocumentFragment();
      for (const card of visible) {
        const count = state.owned[card.entry.id];
        const tile = el(count ? "button" : "div", "gacha-tile" + (count ? "" : " is-missing"));
        tile.dataset.rarity = card.rarity;
        const tileMeta = el("span", "gacha-tile-meta");
        tileMeta.append(el("span", "gacha-rarity", card.rarity), el("span", "gacha-tile-count", count ? "×" + count : "未獲得"));
        const art = count ? picture(card, "gacha-tile-picture") : el("span", "gacha-tile-picture gacha-unknown", "？");
        art.setAttribute("aria-hidden", "true");
        const word = el("strong", null, card.entry.hanzi);
        word.lang = "zh-CN";
        tile.append(tileMeta, art, word, el("span", "gacha-tile-gloss", card.entry.gloss));
        if (count) {
          tile.type = "button";
          tile.dataset.gachaCard = card.entry.id;
          tile.setAttribute("aria-controls", result.id);
          tile.setAttribute("aria-label", card.entry.hanzi + "、" + card.rarity + "、" + count + " 枚。 " + card.entry.gloss + "。カードの詳細を選ぶ");
          tile.setAttribute("aria-pressed", String(selectedId === card.entry.id));
          tile.addEventListener("click", () => {
            showCard(card);
            for (const button of grid.querySelectorAll("[data-gacha-card]")) button.setAttribute("aria-pressed", String(Number(button.dataset.gachaCard) === selectedId));
            results.textContent = card.entry.hanzi + "を選択しました。上のカード詳細で発音と復習ができます。";
          });
        } else {
          tile.dataset.gachaMissing = card.entry.id;
        }
        fragment.append(tile);
      }
      grid.replaceChildren(fragment);
      if (focusedId) {
        const replacement = grid.querySelector('[data-gacha-card="' + focusedId + '"]');
        (replacement || ownership).focus({ preventScroll: true });
      }
    }

    function update() {
      wallet.textContent = "🪙 " + state.coins + " コイン";
      pull.disabled = state.coins < cost;
      pity.textContent = "あと " + (guarantee - info.misses) + " 回以内で SR 以上";
      updateCollection();
    }

    const previous = pool.find(card => card.entry.id === info.last);
    showCard(previous);
    update();
    message.textContent = pull.disabled ? "コインが足りません。練習で集めよう。" : "同じカードが出ると 1 コイン戻ります。";
    ownership.addEventListener("change", () => { view.ownership = ownership.value; view.page = 0; updateCollection(); });
    rarity.addEventListener("change", () => { view.rarity = rarity.value; view.page = 0; updateCollection(); });
    search.addEventListener("input", () => { view.query = search.value; view.page = 0; updateCollection(); });
    reset.addEventListener("click", () => {
      view.ownership = "all"; view.rarity = "all"; view.query = ""; view.page = 0;
      ownership.value = "all"; rarity.value = "all"; search.value = "";
      updateCollection();
      search.focus({ preventScroll: true });
    });
    previousPage.addEventListener("click", () => { view.page -= 1; updateCollection(); });
    nextPage.addEventListener("click", () => { view.page += 1; updateCollection(); });
    panel.addEventListener("gacha-wallet-change", () => {
      if (selectedId && !state.owned[selectedId]) {
        const focusedDetail = result.contains(document.activeElement);
        showCard(pool.find(card => card.entry.id === info.last && state.owned[card.entry.id]));
        if (focusedDetail) result.focus({ preventScroll: true });
      }
      update();
      message.textContent = pull.disabled ? "コインが足りません。練習で集めよう。" : "同じカードが出ると 1 コイン戻ります。";
    });
    pull.addEventListener("click", () => {
      const card = ctx.draw();
      if (!card) {
        update();
        message.textContent = "コインが足りません。練習で集めよう。";
        if (pull.disabled) practice.focus({ preventScroll: true });
        return;
      }
      showCard(card, info.duplicate ? "重複 · 1 コイン返却" : "NEW");
      if (view.ownership === "all" && view.rarity === "all" && !normalize(view.query)) view.page = Math.floor(pool.indexOf(card) / pageSize);
      update();
      message.textContent = card.entry.hanzi + "（" + card.rarity + "）を獲得！" + (pull.disabled ? " 練習でコインを集めよう。" : "");
      cabinet.classList.remove("is-drawing");
      void cabinet.offsetWidth;
      cabinet.classList.add("is-drawing");
      if (pull.disabled) practice.focus({ preventScroll: true });
    });
    return panel;
  }

  window.HSK_GACHA = { createDeck, reward, render };
})();
