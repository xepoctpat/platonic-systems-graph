import { EDGE_COLOR, clusterColor, esc } from "./data.js";
import { labelOf, lineSvg, linesFrom, nodeData } from "./lines.js";

const PEER_HEADING = {
  cyan: "Same place, not the same thing",
  magenta: "Same place, opposite value",
  orange: "Partly mixed"
};

function byPartner(lines) {
  const cards = new Map();
  lines.forEach((line) => cards.set(line.partner, [...(cards.get(line.partner) || []), line]));
  return [...cards].sort((a, b) => labelOf(a[0]).localeCompare(labelOf(b[0])));
}

function card([id, lines], tradition) {
  const { cluster } = nodeData(id);
  const reasons = lines
    .map(
      (line) =>
        `<p>${lineSvg(line.type, line.way)}<em>${esc(line.phrase)}</em><br>${esc(line.note || "No reason is recorded for this line.")}</p>`
    )
    .join("");
  const links = lines.map((line) => `${line.type}:${line.way}`).join(" ");
  return (
    `<li class="m-card" data-links="${links}" style="border-color:${clusterColor(cluster)}">` +
    `<button type="button" data-name="${esc(id)}"><i style="background:${clusterColor(cluster)}"></i><strong>${esc(labelOf(id))}</strong>` +
    `<small>${esc(tradition(cluster))}</small></button>${reasons}</li>`
  );
}

// Flow keeps its side: sources left, results right. Peer groups have no
// direction, so each goes to whichever side is shorter.
function sides(id) {
  const lines = linesFrom(id).filter((line) => nodeData(line.partner));
  const left = [];
  const right = [];
  const put = (side, heading, some) => {
    if (some.length) side.push({ heading, cards: byPartner(some) });
  };
  const size = (side) => side.reduce((sum, group) => sum + group.cards.length, 0);
  put(left, "Draws on", lines.filter((line) => line.way === "in"));
  put(right, "Leads to", lines.filter((line) => line.way === "out"));
  Object.entries(PEER_HEADING)
    .map(([type, heading]) => [heading, lines.filter((line) => line.way === "both" && line.type === type)])
    .sort((a, b) => b[1].length - a[1].length)
    .forEach(([heading, some]) => put(size(left) < size(right) ? left : right, heading, some));
  return { left, right };
}

export function focusMapHtml(id, tradition) {
  const data = nodeData(id);
  const { left, right } = sides(id);
  const column = (groups, side) =>
    `<div class="m-side m-${side}">${groups
      .map((group) => `<h4>${group.heading}</h4><ul>${group.cards.map((item) => card(item, tradition)).join("")}</ul>`)
      .join("")}</div>`;
  return (
    `<div class="m-map"><svg class="m-links" aria-hidden="true" fill="none"></svg>${column(left, "left")}` +
    `<div class="m-centre"><div class="m-focus" style="border-color:${clusterColor(data.cluster)}"><strong>${esc(data.label)}</strong>` +
    `<small>${esc(tradition(data.cluster))}</small><p>${esc((data.description || "").trim())}</p></div></div>${column(right, "right")}</div>`
  );
}

function linkSvg(link, near, far, sign) {
  const [type, way] = link.split(":");
  const bend = (far.x - near.x) / 2;
  const d = `M${near.x} ${near.y}C${near.x + bend} ${near.y} ${far.x - bend} ${far.y} ${far.x} ${far.y}`;
  const color = EDGE_COLOR[type];
  const tip = way === "out" ? { ...far, dir: sign } : way === "in" ? { ...near, dir: -sign } : null;
  const head = tip ? `<path d="M${tip.x - 8 * tip.dir} ${tip.y - 5}L${tip.x} ${tip.y}L${tip.x - 8 * tip.dir} ${tip.y + 5}Z" fill="${color}"/>` : "";
  const gap = type === "cyan" || type === "magenta" ? `<path class="t-gap" d="${d}"/>` : "";
  return `<g class="k-${type}"><path class="t-line" d="${d}" stroke="${color}"/>${gap}${head}</g>`;
}

export function drawFocusMap(panel, active) {
  const map = panel.querySelector(".m-map");
  if (!map) return;
  const box = map.getBoundingClientRect();
  const focus = map.querySelector(".m-focus").getBoundingClientRect();
  const focusY = focus.top + focus.height / 2 - box.top;
  map.querySelector(".m-links").innerHTML = [...map.querySelectorAll(".m-card")]
    .map((el) => {
      const rect = el.getBoundingClientRect();
      const onLeft = Boolean(el.closest(".m-left"));
      const near = { x: (onLeft ? focus.left : focus.right) - box.left, y: focusY };
      const far = { x: (onLeft ? rect.right : rect.left) - box.left, y: rect.top + 22 - box.top };
      const links = el.dataset.links.split(" ");
      const paths = links.map((link, i) => linkSvg(link, near, { ...far, y: far.y + i * 9 }, onLeft ? -1 : 1)).join("");
      el.classList.toggle("off", Boolean(active) && active !== el);
      return `<g class="m-link${active && active !== el ? " off" : ""}">${paths}</g>`;
    })
    .join("");
}
