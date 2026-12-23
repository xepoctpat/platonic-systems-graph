import { EDGE_COLOR, EDGE_TYPES, clusterColor, esc } from "./data.js";
import { walkableFrom } from "./layout.js";
import { state } from "./state.js";

const PHRASE = {
  gold: { out: "is a source for", in: "depends on" },
  cyan: { both: "holds the same place as" },
  magenta: { both: "takes the same place, opposed to" },
  green: { out: "returns or restores", in: "is returned or restored by" },
  red: { out: "falls or breaks into", in: "follows from the break in" },
  orange: { both: "partly mixes with" }
};

const KIND = {
  gold: "sources and what depends on them",
  cyan: "same place, not the same thing",
  magenta: "same place, opposite value",
  green: "returns and restorations",
  red: "falls and breaks",
  orange: "partly mixed"
};

const SHAPE = {
  gold: `<path d="M2 10H98" stroke-width="3"/>`,
  cyan: `<path d="M2 7H98M2 13H98" stroke-width="2"/>`,
  magenta: `<path d="M2 7H98M2 13H98M42 19L58 1" stroke-width="2"/>`,
  green: `<path d="M2 10H98" stroke-width="3" stroke-dasharray="14 6"/>`,
  red: `<path d="M2 10L14 4L26 16L38 4L50 16L62 4L74 16L86 10H98" stroke-width="2"/>`,
  orange: `<path d="M2 10H98" stroke-width="3" stroke-dasharray="3 6"/>`
};

const ALWAYS_SHOW_ARCS = 12;

let panel = null;
let focus = "";
let other = "";
let onNavigate = () => {};
const hiddenTypes = new Set();
const MAX_CHAINS = 5;
let chainIndex = 0;

function fold(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .trim()
    .toLowerCase();
}

function nodeData(id) {
  const node = id && state.cy ? state.cy.getElementById(id) : null;
  return node && node.nonempty() && node.data("kind") !== "group" ? node.data() : null;
}

function labelOf(id) {
  const data = nodeData(id);
  return data ? data.label || id : id;
}

function resolveNode(text) {
  const want = fold(text);
  if (!want) return "";
  const nodes = state.cy.nodes().filter((n) => n.data("kind") !== "group");
  const exact = nodes.filter((n) => fold(n.data("label")) === want || n.id() === want);
  if (exact.length) return exact[0].id();
  const starts = nodes.filter((n) => fold(n.data("label")).startsWith(want));
  if (starts.length) return starts[0].id();
  const holds = nodes.filter((n) => fold(n.data("label")).includes(want));
  return holds.length ? holds[0].id() : "";
}

function linesFrom(id) {
  return state.cy
    .getElementById(id)
    .connectedEdges()
    .filter((e) => !e.data("meta"))
    .map((e) => {
      const out = e.data("source") === id;
      const type = e.data("type");
      const words = PHRASE[type] || {};
      const way = e.data("directed") ? (out ? "out" : "in") : "both";
      return {
        partner: out ? e.data("target") : e.data("source"),
        type,
        way,
        phrase: words[way] || words.both || words.out || type,
        note: String(e.data("note") || "").trim()
      };
    });
}

function linesByPartner(id) {
  const partners = new Map();
  linesFrom(id).forEach((line) => {
    if (!partners.has(line.partner)) partners.set(line.partner, []);
    partners.get(line.partner).push(line);
  });
  partners.forEach((lines) => lines.sort((a, b) => EDGE_TYPES.indexOf(a.type) - EDGE_TYPES.indexOf(b.type)));
  return partners;
}

function lineSvg(type, way) {
  const head = way === "out" ? `<path d="M90 4L99 10L90 16" stroke-width="2.5"/>` : "";
  const tail = way === "in" ? `<path d="M10 4L1 10L10 16" stroke-width="2.5"/>` : "";
  return (
    `<svg class="x-line" viewBox="0 0 100 20" aria-hidden="true" fill="none" stroke="${EDGE_COLOR[type] || "#aaa"}">` +
    `${SHAPE[type] || SHAPE.gold}${head}${tail}</svg>`
  );
}

function nameButton(id) {
  const data = nodeData(id);
  return (
    `<button type="button" class="x-name" data-explain="${esc(id)}" style="border-left-color:${clusterColor(data && data.cluster)}">` +
    `<strong>${esc(labelOf(id))}</strong><span>${esc(data ? data.cluster : "")}</span></button>`
  );
}

function lineRow(line, index, named = true) {
  return (
    `<div class="x-relation">` +
    `<div class="x-link">${lineSvg(line.type, line.way)}<span>${esc(line.phrase)}</span></div>` +
    (named ? `<div>${index === 0 ? nameButton(line.partner) : ""}</div>` : "") +
    `<p>${esc(line.note || "No reason is recorded for this line.")}</p></div>`
  );
}

function peersOf(id, listed) {
  return linesFrom(id).filter((line) => line.partner !== focus && listed.has(line.partner));
}

function partnerRow(id, lines, listed) {
  const peers = peersOf(id, listed);
  const count = new Set(peers.map((line) => line.partner)).size;
  const correlation = count
    ? `<details class="x-peers"><summary>Also connects to ${count} other${count === 1 ? "" : "s"} in this list</summary><ul>` +
      peers
        .map(
          (line) =>
            `<li>${lineSvg(line.type, line.way)}<span><strong>${esc(labelOf(id))}</strong> ${esc(line.phrase)} ` +
            `<strong>${esc(labelOf(line.partner))}</strong>. ${esc(line.note)}</span></li>`
        )
        .join("") +
      `</ul></details>`
    : "";
  return (
    `<li class="x-row" data-row="${esc(id)}">${lines.map((line, i) => lineRow(line, i)).join("")}${correlation}</li>`
  );
}

function filterChips(lines) {
  return EDGE_TYPES.filter((type) => lines.some((line) => line.type === type))
    .map((type) => {
      const shown = !hiddenTypes.has(type);
      return (
        `<button type="button" class="x-chip" data-type="${type}" aria-pressed="${shown}">` +
        `${lineSvg(type, "both")}<span>${esc(KIND[type])} · ${lines.filter((line) => line.type === type).length}</span></button>`
      );
    })
    .join("");
}

function sectionTitle(lines) {
  const types = new Set(lines.map((line) => line.type));
  return types.size > 1 ? "More than one kind of line" : KIND[lines[0].type];
}

function singleHtml() {
  const all = linesFrom(focus);
  if (!all.length) return `<p class="x-empty">No lines are recorded for ${esc(labelOf(focus))}.</p>`;
  const sections = new Map();
  const listed = new Set();
  linesByPartner(focus).forEach((lines, id) => {
    const shown = lines.filter((line) => !hiddenTypes.has(line.type));
    if (!shown.length) return;
    listed.add(id);
    const title = sectionTitle(shown);
    if (!sections.has(title)) sections.set(title, []);
    sections.get(title).push([id, shown]);
  });
  const order = ["More than one kind of line", ...EDGE_TYPES.map((type) => KIND[type])];
  const body = order
    .filter((title) => sections.has(title))
    .map(
      (title) =>
        `<h3>${esc(title)}</h3><ul class="x-rows">` +
        sections
          .get(title)
          .sort((a, b) => labelOf(a[0]).localeCompare(labelOf(b[0])))
          .map(([id, lines]) => partnerRow(id, lines, listed))
          .join("") +
        `</ul>`
    )
    .join("");
  return (
    `<div class="x-chips" role="group" aria-label="Kinds of line">${filterChips(all)}</div>` +
    `<div class="x-tree">${body || `<p class="x-empty">Every kind of line is switched off.</p>`}` +
    `<svg class="x-arcs" aria-hidden="true"></svg></div>`
  );
}

function isSchool(id) {
  const data = nodeData(id);
  return Boolean(data) && data.kind === "system";
}

function passesSchool(from, to, ends) {
  return [from, to].some((id) => isSchool(id) && !ends.includes(id));
}

function byFewestSchools(a, b) {
  return a.viaSchool - b.viaSchool || a.nodes.join().localeCompare(b.nodes.join());
}

// Arrows are ignored on purpose: findRoute() prefers routes that follow them,
// which can be longer than the shortest chain.
function shortestChains(src, dst) {
  const ends = [src, dst];
  const reached = new Map([[src, { depth: 0, count: 1, best: [{ nodes: [src], viaSchool: 0 }] }]]);
  const queue = [src];
  for (let i = 0; i < queue.length && queue[i] !== dst; i += 1) {
    const id = queue[i];
    const here = reached.get(id);
    here.best.sort(byFewestSchools);
    here.best.length = Math.min(here.best.length, MAX_CHAINS);
    new Set(walkableFrom(id, true).map((hop) => hop.to)).forEach((to) => {
      if (!reached.has(to)) {
        reached.set(to, { depth: here.depth + 1, count: 0, best: [] });
        queue.push(to);
      }
      const next = reached.get(to);
      if (next.depth !== here.depth + 1) return;
      next.count += here.count;
      const cost = passesSchool(id, to, ends) ? 1 : 0;
      here.best.forEach((chain) => next.best.push({ nodes: [...chain.nodes, to], viaSchool: chain.viaSchool + cost }));
    });
  }
  const end = reached.get(dst);
  if (!end) return { count: 0, chains: [] };
  end.best.sort(byFewestSchools);
  return { count: end.count, chains: end.best.slice(0, MAX_CHAINS).map((chain) => chain.nodes) };
}

function chainHtml() {
  const { count, chains } = shortestChains(focus, other);
  if (!count) return `<h3>Shortest chain</h3><p class="x-empty">No chain of recorded lines joins these two.</p>`;
  const nodes = chains[chainIndex];
  const ends = [focus, other];
  const steps = nodes.slice(1).map((to, i) => {
    const from = nodes[i];
    const school = passesSchool(from, to, ends) ? `<span class="x-school">through a school</span>` : "";
    return (
      `<li class="x-row"><h4><span>Step ${i + 1}</span> from ${esc(labelOf(from))}${school}</h4>` +
      `${linesByPartner(from).get(to).map((line, n) => lineRow(line, n)).join("")}</li>`
    );
  });
  const pager =
    count > 1
      ? `<div class="x-pager"><button type="button" data-chain="-1"${chainIndex === 0 ? " disabled" : ""}>Previous</button>` +
        `<span>Chain ${chainIndex + 1} of ${chains.length}</span>` +
        `<button type="button" data-chain="1"${chainIndex === chains.length - 1 ? " disabled" : ""}>Next</button></div>` +
        `<p class="x-empty">${count} chains are this short${count > chains.length ? `; ${chains.length} are shown` : ""}. ` +
        `Those with the fewest steps through a school come first.</p>`
      : "";
  return (
    `<h3>Shortest chain: ${steps.length} steps</h3>` +
    `<p class="x-empty">Each step is recorded on its own. The chain is not evidence that the two ends are related.</p>${pager}` +
    `<p class="x-chain">${nodes.map((id) => `<span>${esc(labelOf(id))}</span>`).join(`<i aria-label="then">→</i>`)}</p>` +
    `<ol class="x-rows">${steps.join("")}</ol>`
  );
}

function turnChain(by) {
  chainIndex += by;
  render();
  const button = panel.querySelector(`[data-chain="${by}"]`);
  (button.disabled ? panel.querySelector(`[data-chain="${-by}"]`) : button).focus();
}

function pairHtml() {
  const mine = linesByPartner(focus);
  const theirs = linesByPartner(other);
  const direct = mine.get(other) || [];
  const shared = [...mine.keys()]
    .filter((id) => id !== other && theirs.has(id))
    .sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
  const side = (from, lines, id) =>
    `<div class="x-side"><h4>${esc(labelOf(from))} and ${esc(labelOf(id))}</h4>${lines.map((line, i) => lineRow(line, i, false)).join("")}</div>`;
  return (
    `<h3>Direct lines</h3>` +
    (direct.length
      ? `<ul class="x-rows"><li class="x-row">${direct.map((line, i) => lineRow(line, i)).join("")}</li></ul>`
      : `<p class="x-empty">No line is recorded between ${esc(labelOf(focus))} and ${esc(labelOf(other))}.</p>`) +
    `<h3>What both connect to</h3>` +
    (shared.length
      ? `<p class="x-empty">A shared neighbour shows where they meet. It is not evidence of a line between them.</p>` +
        `<ul class="x-rows">${shared
          .map(
            (id) =>
              `<li class="x-row x-meet">${nameButton(id)}<div class="x-sides">` +
              `${side(focus, mine.get(id), id)}${side(other, theirs.get(id), id)}</div></li>`
          )
          .join("")}</ul>`
      : `<p class="x-empty">Nothing in the graph connects to both.</p>`) +
    (direct.length || shared.length ? "" : chainHtml())
  );
}

function drawArcs(activeId) {
  const svg = panel.querySelector(".x-arcs");
  if (!svg) return;
  const box = svg.getBoundingClientRect();
  const middle = new Map();
  panel.querySelectorAll("[data-row]").forEach((row) => {
    const rect = row.getBoundingClientRect();
    middle.set(row.dataset.row, rect.top + Math.min(rect.height / 2, 36) - box.top);
  });
  const pairs = [];
  middle.forEach((y, id) => {
    linesFrom(id).forEach((line) => {
      if (line.way === "in" || !middle.has(line.partner)) return;
      if (line.way === "both" && id > line.partner) return;
      pairs.push({ a: id, b: line.partner, y1: y, y2: middle.get(line.partner), type: line.type });
    });
  });
  const quiet = pairs.length > ALWAYS_SHOW_ARCS;
  const touched = new Set();
  svg.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
  svg.innerHTML = pairs
    .map((pair) => {
      const on = pair.a === activeId || pair.b === activeId;
      if (on) touched.add(pair.a).add(pair.b);
      if (!on && quiet) return "";
      const reach = Math.min(box.width - 6, 18 + Math.abs(pair.y2 - pair.y1) * 0.12);
      return (
        `<path d="M2 ${pair.y1}C${reach} ${pair.y1} ${reach} ${pair.y2} 2 ${pair.y2}" fill="none" ` +
        `stroke="${EDGE_COLOR[pair.type] || "#aaa"}" stroke-width="${on ? 3 : 1.5}" opacity="${on ? 1 : activeId ? 0.15 : 0.45}"/>`
      );
    })
    .join("");
  panel.querySelectorAll("[data-row]").forEach((row) => {
    row.classList.toggle("on", touched.has(row.dataset.row));
  });
}

function options() {
  return state.cy
    .nodes()
    .filter((n) => n.data("kind") !== "group")
    .map((n) => n.data("label") || n.id())
    .sort((a, b) => a.localeCompare(b))
    .map((label) => `<option value="${esc(label)}"></option>`)
    .join("");
}

function render() {
  const data = nodeData(focus);
  const count = linesFrom(focus).length;
  panel.innerHTML =
    `<div class="explain">` +
    `<form class="x-pick">` +
    `<label>Start from <input id="explain-from" list="explain-nodes" autocomplete="off" value="${esc(labelOf(focus))}"></label>` +
    `<label>Compare with <input id="explain-with" list="explain-nodes" autocomplete="off" placeholder="optional" value="${esc(other ? labelOf(other) : "")}"></label>` +
    `<button type="submit">Show</button>` +
    (other ? `<button type="button" data-clear-pair>Stop comparing</button>` : "") +
    `<span class="x-miss" role="status"></span>` +
    `<datalist id="explain-nodes">${options()}</datalist></form>` +
    `<header class="x-focus" style="border-left-color:${clusterColor(data.cluster)}">` +
    `<h2>${esc(data.label)}${other ? ` and ${esc(labelOf(other))}` : ""}</h2>` +
    (other
      ? ""
      : `<p>${esc((data.description || "").trim())}</p>` +
        `<p class="x-count">${count} line${count === 1 ? "" : "s"}. Each row starts at ${esc(data.label)}: the line, the name it reaches, and the reason. ` +
        `Curves on the right join names that also connect to each other.</p>`) +
    `</header>${other ? pairHtml() : singleHtml()}</div>`;
  drawArcs("");
}

function navigate(nextFocus, nextOther) {
  focus = nextFocus;
  other = nextOther && nextOther !== nextFocus ? nextOther : "";
  chainIndex = 0;
  render();
  panel.scrollTop = 0;
  onNavigate(focus, other);
}

function submit(ev) {
  ev.preventDefault();
  const from = panel.querySelector("#explain-from").value;
  const versus = panel.querySelector("#explain-with").value;
  const a = resolveNode(from);
  const b = resolveNode(versus);
  if (!a || (versus.trim() && !b)) {
    panel.querySelector(".x-miss").textContent = `Nothing in the graph matches “${a ? versus : from}”.`;
    return;
  }
  navigate(a, b);
}

function activeRow(target) {
  const row = target.closest && target.closest("[data-row]");
  return row ? row.dataset.row : "";
}

function mount(el) {
  panel = el;
  panel.addEventListener("submit", submit);
  panel.addEventListener("click", (ev) => {
    const name = ev.target.closest("[data-explain]");
    if (name) return navigate(name.dataset.explain, "");
    if (ev.target.closest("[data-clear-pair]")) return navigate(focus, "");
    const turn = ev.target.closest("[data-chain]");
    if (turn) return turnChain(Number(turn.dataset.chain));
    const chip = ev.target.closest("[data-type]");
    if (!chip) return undefined;
    const type = chip.dataset.type;
    if (!hiddenTypes.delete(type)) hiddenTypes.add(type);
    render();
    panel.querySelector(`[data-type="${type}"]`).focus();
    return undefined;
  });
  panel.addEventListener("mouseover", (ev) => drawArcs(activeRow(ev.target)));
  panel.addEventListener("mouseleave", () => drawArcs(""));
  panel.addEventListener("focusin", (ev) => drawArcs(activeRow(ev.target)));
  panel.addEventListener("toggle", (ev) => drawArcs(activeRow(ev.target)), true);
  window.addEventListener("resize", () => {
    if (state.explainOn) drawArcs("");
  });
}

export function renderExplain(el, id, withId, navigated) {
  if (!panel) mount(el);
  onNavigate = navigated;
  const latest = (state.latestMeta.nodes || []).find(nodeData);
  const start = [id, focus, latest].find(nodeData) || state.cy.nodes()[0].id();
  navigate(start, nodeData(withId) ? withId : "");
}
