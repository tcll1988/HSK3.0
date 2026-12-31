#!/usr/bin/env python3
"""从 animCJK 生成写字练习用的笔画数据。

    git clone --depth 1 https://github.com/parsimonhi/animCJK
    python3 tools/strokes/build.py animCJK

读 data/chars.js（书写字）和 tools/strokes/japan.tsv（和日本写法的对照），
写出 data/writing.js（分组和对照表）和 data/strokes/*.js（每 10 个字一个文件）。
只用 Python 自带的功能，不用安装别的东西。
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KEYS = ["1-2", "3", "4", "5", "6", "7-9"]
SIZE = 10
# animCJK 的笔顺和《汉典》等不一致的字：新的顺序（原来的第几画）
ORDER = {"兜": [3, 4, 5, 6, 7, 1, 2, 8, 9, 10, 11]}
NOTICE = """/* Stroke outlines and medians for the handwriting practice.
 * Source: animCJK (https://github.com/parsimonhi/animCJK), derived from the fonts
 * Arphic PL KaitiM GB and Arphic PL KaitiM Big5 and from Make Me a Hanzi.
 * Arphic Public License: see licenses/ARPHICPL.txt and licenses/README.md. No warranty.
 * CHANGED 2026-12-31 by tools/strokes/build.py: subset of the 1,200 HSK 3.0 writing
 * characters, Japanese and Chinese forms put together, field names shortened%s.
 * This changed version is free to copy and change under the same licence. */
"""


def load(path):
    with open(path, encoding="utf8") as handle:
        return {item["character"]: item for item in (json.loads(line) for line in handle if line.strip())}


def write_lists():
    text = open(os.path.join(ROOT, "data/chars.js"), encoding="utf8").read()
    part = text[text.index("write:"):]
    found = dict(re.findall(r'"([\d-]+)":\s*\{[^}]*?chars:\s*"([^"]+)"', part))
    return {key: list(found[key]) for key in KEYS}


def moved(a, b):
    """书写位置不同的画：返回日本、中国各自的画号（从 1 开始）。画数相同才比较。"""
    def points(median, n=12):
        lengths, total = [0], 0
        for (x0, y0), (x1, y1) in zip(median, median[1:]):
            total += ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** .5
            lengths.append(total)
        out, j = [], 0
        for i in range(n):
            t = total * i / (n - 1)
            while j < len(lengths) - 2 and lengths[j + 1] < t:
                j += 1
            span = (lengths[j + 1] - lengths[j]) or 1
            u = (t - lengths[j]) / span
            out.append(tuple(p + (q - p) * u for p, q in zip(median[j], median[j + 1])))
        return out

    def far(p, q):
        return sum(abs(x0 - x1) + abs(y0 - y1) for (x0, y0), (x1, y1) in zip(p, q)) / len(p)

    left, right = [points(m) for m in a], [points(m) for m in b]
    pairs = sorted((far(p, q), i, j) for i, p in enumerate(left) for j, q in enumerate(right))
    match, used = {}, set()
    for _, i, j in pairs:
        if i not in match and j not in used:
            match[i] = j
            used.add(j)
    return [i + 1 for i in range(len(left)) if match[i] != i], sorted(match[i] + 1 for i in range(len(left)) if match[i] != i)


def main():
    source = sys.argv[1]
    zh, ja = load(os.path.join(source, "graphicsZhHans.txt")), load(os.path.join(source, "graphicsJa.txt"))
    lists = write_lists()
    table = {}
    for line in open(os.path.join(ROOT, "tools/strokes/japan.tsv"), encoding="utf8"):
        if line.strip() and not line.startswith("#"):
            ch, kind, forms = line.rstrip("\n").split("\t")
            table[ch] = (kind, forms)
    every = [ch for key in KEYS for ch in lists[key]]
    missing = [ch for ch in every if ch not in zh] + [ch for ch in table if ch not in every]
    if missing:
        sys.exit("没有笔画数据，或不在书写字表里：" + "".join(missing))

    folder = os.path.join(ROOT, "data/strokes")
    os.makedirs(folder, exist_ok=True)
    for name in os.listdir(folder):
        if name.endswith(".js"):
            os.remove(os.path.join(folder, name))
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    count = 0
    for key in KEYS:
        for start in range(0, len(lists[key]), SIZE):
            rows, changed = [], ""
            for ch in lists[key][start:start + SIZE]:
                strokes, medians = zh[ch]["strokes"], zh[ch]["medians"]
                if ch in ORDER:
                    strokes, medians = ([part[i - 1] for i in ORDER[ch]] for part in (strokes, medians))
                    changed += ", stroke order of %s corrected" % ch
                item = {"s": strokes, "m": medians}
                kind, forms = table.get(ch, ("", ""))
                if kind:
                    item["j"] = [[form, ja[form]["strokes"]] for form in forms]
                if kind == "o":
                    # 只有起点要显示数字
                    left, right = moved(ja[ch]["medians"], medians)
                    item["o"] = [[[n] + ja[ch]["medians"][n - 1][0] for n in left], [[n] + medians[n - 1][0] for n in right]]
                rows.append(dump(ch) + ":" + dump(item))
            name = "%s_%02d.js" % (key, start // SIZE + 1)
            with open(os.path.join(folder, name), "w", encoding="utf8") as handle:
                handle.write(NOTICE % changed + "HSK_STROKES({\n" + ",\n".join(rows) + "\n});\n")
            count += 1
    with open(os.path.join(ROOT, "data/writing.js"), "w", encoding="utf8") as handle:
        handle.write("/* 写字练习：笔画文件每 size 个字一个（data/strokes/级别_序号.js）；japan 是和日本写法不一样的字。\n"
                     " * 由 tools/strokes/build.py 从 tools/strokes/japan.tsv 生成，不要直接改这里。\n"
                     " * f = 字形不同，n = 画数不同，o = 笔顺不同，s = 形状稍有不同 */\n"
                     "window.HSK_WRITING = {\n  size: %d,\n  japan: {\n" % SIZE)
        handle.write(",\n".join("    " + dump(ch) + ": " + dump(list(table[ch])) for ch in every if ch in table) + "\n  }\n};\n")
    print(len(every), "字", count, "个文件，和日本不一样的", len(table), "字")


main()
