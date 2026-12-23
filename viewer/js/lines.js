import { EDGE_COLOR, EDGE_TYPES } from "./data.js";
import { state } from "./state.js";

const PHRASE = {
  gold: { out: "is a source for", in: "depends on" },
  cyan: { both: "holds the same place as" },
  magenta: { both: "takes the same place, opposed to" },
  green: { out: "returns or restores", in: "is returned or restored by" },
  red: { out: "falls or breaks into", in: "follows from the break in" },
  orange: { both: "partly mixes with" }
};

export const KIND = {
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

export function fold(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .trim()
    .toLowerCase();
}

export function nodeData(id) {
  const node = id && state.cy ? state.cy.getElementById(id) : null;
  return node && node.nonempty() && node.data("kind") !== "group" ? node.data() : null;
}

export function labelOf(id) {
  const data = nodeData(id);
  return data ? data.label || id : id;
}

export function resolveNode(text) {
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

export function linesFrom(id) {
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

export function linesByPartner(id) {
  const partners = new Map();
  linesFrom(id).forEach((line) => {
    if (!partners.has(line.partner)) partners.set(line.partner, []);
    partners.get(line.partner).push(line);
  });
  partners.forEach((lines) => lines.sort((a, b) => EDGE_TYPES.indexOf(a.type) - EDGE_TYPES.indexOf(b.type)));
  return partners;
}

export function lineSvg(type, way) {
  const head = way === "out" ? `<path d="M90 4L99 10L90 16" stroke-width="2.5"/>` : "";
  const tail = way === "in" ? `<path d="M10 4L1 10L10 16" stroke-width="2.5"/>` : "";
  return (
    `<svg class="x-line" viewBox="0 0 100 20" aria-hidden="true" fill="none" stroke="${EDGE_COLOR[type] || "#aaa"}">` +
    `${SHAPE[type] || SHAPE.gold}${head}${tail}</svg>`
  );
}
