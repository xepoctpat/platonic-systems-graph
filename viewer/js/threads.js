import { EDGE_COLOR, EDGE_TYPES, clusterColor, esc } from "./data.js";
import { drawFocusMap, focusMapHtml } from "./focusmap.js";
import { KIND, fold, labelOf, lineSvg, linesFrom, nodeData, resolveNode } from "./lines.js";
import { state } from "./state.js";

const TOP = 150;
const BOTTOM = 350;
const HEIGHT = 530;
const EDGE_PAD = 60;
const MIN_STEP = 17;
const LABEL_MAX = 22;

let panel = null;
let onNavigate = () => {};
let scrollTick = 0;
let view = { school: "", versus: "", name: "", to: "" };
let chart = { top: [], bottom: [], threads: [] };
const hiddenTypes = new Set();

const title = (cluster) => cluster.replace(/(^|[-\s])\w/g, (c) => c.toUpperCase()).replace(/-/g, " ");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const clip = (text) => (text.length > LABEL_MAX ? text.slice(0, LABEL_MAX - 1).trimEnd() + "…" : text);
const byLabel = (a, b) => labelOf(a).localeCompare(labelOf(b));

function clusters() {
  const names = new Set();
  state.cy.nodes().forEach((n) => {
    if (nodeData(n.id())) names.add(n.data("cluster"));
  });
  return [...names].sort((a, b) => title(a).localeCompare(title(b)));
}

function namesIn(cluster) {
  return state.cy
    .nodes()
    .filter((n) => n.data("cluster") === cluster && nodeData(n.id()))
    .map((n) => n.id())
    .sort(byLabel);
}

function crossLines(cluster) {
  return namesIn(cluster).flatMap((from) =>
    linesFrom(from)
      .filter((line) => nodeData(line.partner) && nodeData(line.partner).cluster !== cluster)
      .map((line) => ({ ...line, from, to: line.partner, other: nodeData(line.partner).cluster }))
  );
}

function countBy(items, key) {
  const counts = new Map();
  items.forEach((item) => counts.set(item[key], (counts.get(item[key]) || 0) + 1));
  return counts;
}

function allSchoolsChart() {
  const row = clusters().map((id) => ({ id, label: title(id), group: "", color: clusterColor(id) }));
  const threads = row.flatMap(({ id }) =>
    [...countBy(crossLines(id), "other")].map(([other, count]) => ({
      from: id,
      to: other,
      color: clusterColor(id),
      width: 0.8 + Math.sqrt(count) * 0.7,
      text: `${title(id)} and ${title(other)}: ${plural(count, "line")}`
    }))
  );
  return { top: row, bottom: row, threads };
}

// Groups the far row by tradition, then sorts groups and names by where their
// threads start, so that related ends sit near each other.
function schoolChart(lines) {
  const top = namesIn(view.school);
  const place = new Map(top.map((id, i) => [id, i]));
  const mean = (some) => some.reduce((sum, line) => sum + place.get(line.from), 0) / some.length;
  const pull = (key) => {
    const groups = new Map();
    lines.forEach((line) => groups.set(line[key], [...(groups.get(line[key]) || []), line]));
    return new Map([...groups].map(([id, some]) => [id, mean(some)]));
  };
  const groupPull = pull("other");
  const namePull = pull("to");
  const bottom = [...namePull.keys()].sort((a, b) => {
    const ca = nodeData(a).cluster;
    const cb = nodeData(b).cluster;
    return groupPull.get(ca) - groupPull.get(cb) || ca.localeCompare(cb) || namePull.get(a) - namePull.get(b) || byLabel(a, b);
  });
  const dot = (id) => {
    const { cluster } = nodeData(id);
    return { id, label: labelOf(id), group: cluster, color: clusterColor(cluster) };
  };
  const threads = lines.map((line) => ({
    ...line,
    color: EDGE_COLOR[line.type],
    text: `${labelOf(line.from)} ${line.phrase} ${labelOf(line.to)}. ${line.note}`
  }));
  return { top: top.map(dot), bottom: bottom.map(dot), threads };
}

function shownLines() {
  return crossLines(view.school).filter(
    (line) => (!view.versus || line.other === view.versus) && !hiddenTypes.has(line.type)
  );
}

function threadSvg(thread, i, x1, x2) {
  const mid = (TOP + BOTTOM) / 2;
  const d = `M${x1} ${TOP}C${x1} ${mid} ${x2} ${mid} ${x2} ${BOTTOM}`;
  const cx = (x1 + x2) / 2;
  const { type, color, way } = thread;
  let marks = "";
  if (type === "cyan" || type === "magenta") marks += `<path class="t-gap" d="${d}"/>`;
  if (type === "magenta") marks += `<path d="M${cx - 6} ${mid + 6}L${cx + 6} ${mid - 6}" stroke="${color}" stroke-width="2"/>`;
  if (type === "red") marks += `<path d="M${cx} ${mid - 12}l5 5l-10 6l10 6l-5 5" stroke="${color}" stroke-width="2"/>`;
  if (way === "out") marks += `<path d="M${x2 - 4} ${BOTTOM - 14}L${x2} ${BOTTOM - 6}L${x2 + 4} ${BOTTOM - 14}" stroke="${color}" stroke-width="2"/>`;
  if (way === "in") marks += `<path d="M${x1 - 4} ${TOP + 14}L${x1} ${TOP + 6}L${x1 + 4} ${TOP + 14}" stroke="${color}" stroke-width="2"/>`;
  return (
    `<g class="t-thread ${type ? "k-" + type : ""}" data-thread="${i}">` +
    `<path class="t-hit" d="${d}"/><path class="t-line" d="${d}" stroke="${color}"${thread.width ? ` style="stroke-width:${thread.width.toFixed(1)}"` : ""}/>${marks}</g>`
  );
}

function bandSvg(items, x, y, labelY, below) {
  let out = "";
  let lane = 0;
  for (let i = 0; i < items.length; ) {
    let j = i;
    while (j + 1 < items.length && items[j + 1].group === items[i].group) j += 1;
    const { group, color } = items[i];
    if (group) {
      const drop = below ? 14 * (lane % 3) : 0;
      lane += 1;
      out +=
        `<rect x="${x(i) - 6}" y="${y}" width="${x(j) - x(i) + 12}" height="5" rx="2.5" fill="${color}"/>` +
        `<text class="t-band" x="${(x(i) + x(j)) / 2}" y="${labelY + drop}" text-anchor="middle">${esc(title(group))}</text>`;
    }
    i = j + 1;
  }
  return out;
}

function dotSvg(item, x, below) {
  const y = below ? BOTTOM : TOP;
  const label = below
    ? `<text transform="translate(${x + 3} ${y + 14}) rotate(-52)" text-anchor="end">${esc(clip(item.label))}</text>`
    : `<text transform="translate(${x + 2} ${y - 11}) rotate(-52)">${esc(clip(item.label))}</text>`;
  return (
    `<g class="t-dot" data-dot="${esc(item.id)}" data-row="${below ? "bottom" : "top"}" role="button" tabindex="0" aria-label="${esc(item.label)}">` +
    `<circle class="t-hit" cx="${x}" cy="${y}" r="9"/><circle cx="${x}" cy="${y}" r="5" fill="${item.color}"/>${label}<title>${esc(item.label)}</title></g>`
  );
}

function chartSvg({ top, bottom, threads }) {
  const longest = Math.max(top.length, bottom.length, 2);
  const width = Math.max(1080, EDGE_PAD * 2 + MIN_STEP * (longest - 1));
  const spread = (count) => {
    const step = Math.min((width - EDGE_PAD * 2) / Math.max(count - 1, 1), 110);
    const start = (width - step * (count - 1)) / 2;
    return (i) => start + i * step;
  };
  const xTop = spread(top.length);
  const xBottom = spread(bottom.length);
  const placeTop = new Map(top.map((item, i) => [item.id, xTop(i)]));
  const placeBottom = new Map(bottom.map((item, i) => [item.id, xBottom(i)]));
  const seen = new Map();
  const drawn = threads.map((thread, i) => {
    const key = `${thread.from}>${thread.to}`;
    const nth = seen.get(key) || 0;
    seen.set(key, nth + 1);
    return threadSvg(thread, i, placeTop.get(thread.from) + nth * 5, placeBottom.get(thread.to) + nth * 5);
  });
  return (
    `<svg class="t-chart" viewBox="0 ${view.school ? 0 : 30} ${width} ${view.school ? HEIGHT : HEIGHT - 80}" style="min-width:${width}px" role="group" aria-label="Two rows of names joined by threads" fill="none">` +
    bandSvg(top, xTop, 26, 18, false) +
    bandSvg(bottom, xBottom, BOTTOM + 122, BOTTOM + 144, true) +
    drawn.join("") +
    top.map((item, i) => dotSvg(item, xTop(i), false)).join("") +
    bottom.map((item, i) => dotSvg(item, xBottom(i), true)).join("") +
    `</svg>`
  );
}

function selectedThread(thread) {
  if (!view.name) return true;
  const touches = thread.from === view.name || thread.to === view.name;
  return touches && (!view.to || thread.from === view.to || thread.to === view.to);
}

function light(test) {
  const lit = new Set();
  panel.querySelectorAll(".t-thread").forEach((el) => {
    const thread = chart.threads[Number(el.dataset.thread)];
    const on = test(thread);
    el.classList.toggle("off", !on);
    if (on) lit.add("top" + thread.from).add("bottom" + thread.to);
  });
  panel.querySelectorAll(".t-dot").forEach((el) => {
    const own = el.dataset.dot === view.name;
    el.classList.toggle("off", !own && !lit.has(el.dataset.row + el.dataset.dot));
    el.classList.toggle("sel", own || el.dataset.dot === view.to);
  });
}

function say(text) {
  panel.querySelector(".t-say").textContent = text || "Point at a dot or a thread to follow it. Click to keep it.";
}

function preview(target) {
  const dot = target && target.closest("[data-dot]");
  const strand = target && target.closest("[data-thread]");
  if (dot) {
    const { dot: id, row } = dot.dataset;
    const test = (thread) => (row === "top" ? thread.from : thread.to) === id;
    light(test);
    say(`${view.school ? labelOf(id) : title(id)}: ${plural(chart.threads.filter(test).length, "thread")}`);
  } else if (strand) {
    const thread = chart.threads[Number(strand.dataset.thread)];
    light((other) => other === thread);
    say(thread.text);
  } else {
    light(selectedThread);
    say("");
  }
}

function pill(attr, value, label, count, on) {
  return `<button type="button" class="t-pill" ${attr}="${esc(value)}" aria-pressed="${on}">${label} <b>${count}</b></button>`;
}

function kindPills() {
  const counts = countBy(
    crossLines(view.school).filter((line) => !view.versus || line.other === view.versus),
    "type"
  );
  return EDGE_TYPES.filter((type) => counts.has(type))
    .map((type) => pill("data-kind", type, lineSvg(type, "both") + esc(KIND[type]), counts.get(type), !hiddenTypes.has(type)))
    .join("");
}

function nameButton(id) {
  const { cluster } = nodeData(id);
  return (
    `<button type="button" class="x-name" data-name="${esc(id)}" style="border-left-color:${clusterColor(cluster)}">` +
    `<strong>${esc(labelOf(id))}</strong><span>${esc(title(cluster))}</span></button>`
  );
}

function passage(from, line) {
  return (
    `<li class="t-passage">${nameButton(from)}` +
    `<div class="x-link">${lineSvg(line.type, line.way)}<span>${esc(line.phrase)}</span></div>` +
    `${nameButton(line.partner)}<p>${esc(line.note || "No reason is recorded for this line.")}</p></li>`
  );
}

const passages = (rows) => `<ol class="t-passages">${rows.join("")}</ol>`;

function readingHtml() {
  if (!view.school) {
    return (
      `<h3>Or pick a tradition by name</h3><div class="t-pills">` +
      clusters()
        .map((id) => pill("data-school", id, `<i style="background:${clusterColor(id)}"></i>${esc(title(id))}`, crossLines(id).length, false))
        .join("") +
      `</div><p class="x-empty">The number counts lines to other traditions.</p>`
    );
  }
  if (!view.name) {
    const rows = shownLines().map((line) => passage(line.from, line));
    return `<h3>Read the lines <small>${plural(rows.length, "line")}</small></h3>${rows.length ? passages(rows) : `<p class="x-empty">No lines are shown. Switch a kind of line back on.</p>`}`;
  }
  const clear = `<button type="button" data-clear>Show all lines</button>`;
  const lines = linesFrom(view.name).filter((line) => nodeData(line.partner));
  if (view.to) {
    const rows = lines.filter((line) => line.partner === view.to).map((line) => passage(view.name, line));
    return (
      `<div class="t-head"><h3>${esc(labelOf(view.name))} and ${esc(labelOf(view.to))}</h3>` +
      `<button type="button" data-open-explain="${esc(view.name)}" data-with="${esc(view.to)}">Explain this pair</button>${clear}</div>` +
      passages(rows)
    );
  }
  const data = nodeData(view.name);
  return (
    `<div class="t-head"><h3>${esc(data.label)}</h3>` +
    (data.cluster === view.school ? "" : `<button type="button" data-school="${esc(data.cluster)}">Open ${esc(title(data.cluster))}</button>`) +
    `<button type="button" data-open-explain="${esc(view.name)}">Explain these lines</button>${clear}</div>` +
    focusMapHtml(view.name, title)
  );
}

function introHtml() {
  if (!view.school) {
    return (
      `<h2>All traditions</h2><p>Both rows list the same traditions. A thread joins two that share recorded lines, and a thicker thread means more of them. ` +
      `Its colour is the tradition on top. Click a tradition to see the names behind its threads.</p>`
    );
  }
  const school = esc(title(view.school));
  return (
    `<h2>${school}${view.versus ? ` and ${esc(title(view.versus))}` : ""}</h2>` +
    `<p>The top row is ${school}. The bottom row is what it connects to elsewhere. Each thread is one recorded line, and its style shows the kind of relation. ` +
    `Click a name to see what it draws on and leads to. Names are placed to keep threads short, so a crossing has no meaning.</p>`
  );
}

function partnerPills() {
  const counts = countBy(crossLines(view.school), "other");
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return (
    pill("data-versus", "", "Every tradition", total, !view.versus) +
    [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([id, count]) => pill("data-versus", id, `<i style="background:${clusterColor(id)}"></i>${esc(title(id))}`, count, id === view.versus))
      .join("")
  );
}

function searchOptions() {
  const labels = state.cy
    .nodes()
    .filter((n) => nodeData(n.id()))
    .map((n) => labelOf(n.id()));
  return [...new Set([...clusters().map(title), ...labels])].map((label) => `<option value="${esc(label)}"></option>`).join("");
}

function render() {
  const next = view.school ? schoolChart(shownLines()) : allSchoolsChart();
  panel.innerHTML =
    `<div class="threads"><div class="t-top">` +
    (view.school ? `<button type="button" data-home>All traditions</button>` : "") +
    `<form class="t-find"><label>Find <input id="thread-find" list="thread-options" autocomplete="off" placeholder="a name or a tradition"></label>` +
    `<button type="submit">Go</button><span class="x-miss" role="status"></span><datalist id="thread-options">${searchOptions()}</datalist></form></div>` +
    `<header class="t-intro">${introHtml()}</header>` +
    (view.school
      ? `<div class="t-pills" role="group" aria-label="Connected traditions">${partnerPills()}</div>` +
        `<div class="t-pills t-kinds" role="group" aria-label="Kinds of line">${kindPills()}</div>`
      : "") +
    `<div class="t-wrap">${chartSvg(next)}</div><p class="t-say"></p>` +
    `<section class="t-reading" aria-live="polite">${readingHtml()}</section></div>`;
  // Replacing a focused dot fires focusout, which still needs the old chart.
  chart = next;
  light(selectedThread);
  say("");
  drawFocusMap(panel);
}

function readNow() {
  panel.querySelector(".t-reading").innerHTML = readingHtml();
  light(selectedThread);
  say("");
  drawFocusMap(panel);
}

function settle() {
  if (view.name) panel.querySelector(".t-reading").scrollIntoView({ block: "start" });
  else panel.scrollTop = 0;
}

function go(next) {
  const chartChanges = next.school !== view.school || next.versus !== view.versus;
  view = next;
  if (chartChanges) render();
  else readNow();
  settle();
  onNavigate(view);
}

function pickName(id) {
  if (view.name === id && !view.to) return go({ ...view, name: "", to: "" });
  const drawn = [...chart.top, ...chart.bottom].some((item) => item.id === id);
  if (drawn) return go({ ...view, name: id, to: "" });
  return go({ school: nodeData(id).cluster, versus: "", name: id, to: "" });
}

function pickThread(thread) {
  if (view.school) return go({ ...view, name: thread.from, to: thread.to });
  return go({ school: thread.from, versus: thread.to, name: "", to: "" });
}

function find(text) {
  const want = fold(text);
  if (!want) return undefined;
  const school = clusters().find((id) => fold(title(id)) === want || id === want);
  if (school) return go({ school, versus: "", name: "", to: "" });
  const id = resolveNode(text);
  if (id) return go({ school: nodeData(id).cluster, versus: "", name: id, to: "" });
  panel.querySelector(".x-miss").textContent = `Nothing in the graph matches “${text}”.`;
  return undefined;
}

function click(ev) {
  const hit = (attr) => ev.target.closest(`[data-${attr}]`);
  const dot = hit("dot");
  if (dot) {
    if (view.school) return pickName(dot.dataset.dot);
    return go({ school: dot.dataset.dot, versus: "", name: "", to: "" });
  }
  if (hit("thread")) return pickThread(chart.threads[Number(hit("thread").dataset.thread)]);
  if (hit("home")) return go({ school: "", versus: "", name: "", to: "" });
  if (hit("clear")) return go({ ...view, name: "", to: "" });
  if (hit("school")) return go({ school: hit("school").dataset.school, versus: "", name: "", to: "" });
  if (hit("versus")) return go({ ...view, versus: hit("versus").dataset.versus, name: "", to: "" });
  if (hit("name")) return pickName(hit("name").dataset.name);
  const kind = hit("kind");
  if (!kind) return undefined;
  const type = kind.dataset.kind;
  if (!hiddenTypes.delete(type)) hiddenTypes.add(type);
  render();
  panel.querySelector(`[data-kind="${type}"]`).focus();
  return undefined;
}

function mount(el) {
  panel = el;
  panel.addEventListener("click", click);
  panel.addEventListener("submit", (ev) => {
    ev.preventDefault();
    find(panel.querySelector("#thread-find").value);
  });
  panel.addEventListener("keydown", (ev) => {
    const dot = ev.target.closest(".t-dot");
    if (!dot || (ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    click(ev);
  });
  const follow = (ev) => {
    if (ev.target.closest(".t-wrap")) preview(ev.target);
  };
  const followCard = (ev) => drawFocusMap(panel, ev.target.closest(".m-card"));
  panel.addEventListener("mouseover", followCard);
  panel.addEventListener("focusin", followCard);
  panel.addEventListener("scroll", () => {
    cancelAnimationFrame(scrollTick);
    scrollTick = requestAnimationFrame(() => drawFocusMap(panel));
  });
  window.addEventListener("resize", () => {
    if (state.threadsOn) drawFocusMap(panel);
  });
  panel.addEventListener("mouseover", follow);
  panel.addEventListener("focusin", follow);
  panel.addEventListener("mouseout", (ev) => {
    if (ev.target.closest(".t-wrap") && !(ev.relatedTarget && ev.relatedTarget.closest(".t-wrap"))) preview(null);
  });
  panel.addEventListener("focusout", (ev) => {
    if (ev.target.closest(".t-dot")) preview(null);
  });
}

export function renderThreads(el, wanted, navigated) {
  if (!panel) mount(el);
  onNavigate = navigated;
  const known = new Set(clusters());
  const name = nodeData(wanted.name) ? wanted.name : "";
  const school = known.has(wanted.school) ? wanted.school : name ? nodeData(name).cluster : "";
  const linked = name && linesFrom(name).some((line) => line.partner === wanted.to);
  const versus = school && crossLines(school).some((line) => line.other === wanted.versus) ? wanted.versus : "";
  view = { school, versus, name: school ? name : "", to: linked ? wanted.to : "" };
  render();
  settle();
  onNavigate(view);
}
