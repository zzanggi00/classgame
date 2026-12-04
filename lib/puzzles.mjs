import { randomInt } from "node:crypto";
import { createRequire } from "node:module";

const catalog = createRequire(import.meta.url)("./puzzle-catalog.json");

export function hasPuzzle(game) {
  return Object.hasOwn(catalog, game);
}

export function puzzleCount(game) {
  return catalog[game].length;
}

// Stored IDs are one-based positions in the catalog. Keep published positions stable.
export function puzzleFor(game, id) {
  return hasPuzzle(game) && Number.isInteger(id) ? catalog[game][id - 1] : undefined;
}

export function choosePuzzle(game, recentIds) {
  const recent = new Set(recentIds);
  const choices = catalog[game].map((_, index) => index + 1).filter(id => !recent.has(id));
  return choices[randomInt(choices.length)];
}
