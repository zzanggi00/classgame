import { randomInt } from "node:crypto";
import { puzzleFor } from "./puzzles.mjs";

export const GAME_IDS = Object.freeze(["slide", "blocks", "sudoku", "color", "nono", "sky", "memory"]);

const answers = {
  slide: "123456780",
  sudoku: "1234341221434321",
  sky: "2143341242311324",
  color: "0121012221222220222000200",
  nono: "0111011011111110111000100"
};
const uploadGraceMs = 8_000;
const width = 8;
const height = 13;
const blockShapes = [
  [[0, 0], [1, 0], [0, 1]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [0, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1]]
];
const pieceOrder = [0, 1, 2, 4, 3, 1, 0, 2, 3, 4];

export function limit(game) {
  return game === "blocks" ? 90_000 : 300_000;
}

export function makeDeck() {
  const deck = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function requireResult(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}

function validBoard(game, board, puzzleId) {
  const answer = puzzleId == null ? answers[game] : puzzleFor(game, puzzleId)?.answer;
  if (!answer || !Array.isArray(board) || board.length !== answer.length) return false;
  const allowCross = game === "nono" || game === "color";
  return [...answer].every((digit, index) => {
    const cell = board[index];
    return (allowCross && cell === -1 ? 0 : cell) === Number(digit);
  });
}

function validMatches(deck, pairs) {
  if (!Array.isArray(deck) || deck.length !== 12 || !Array.isArray(pairs) ||
      pairs.length !== 12 || new Set(pairs).size !== 12) return false;
  for (let i = 0; i < pairs.length; i += 2) {
    const left = pairs[i];
    const right = pairs[i + 1];
    if (!Number.isInteger(left) || left < 0 || left >= deck.length ||
        !Number.isInteger(right) || right < 0 || right >= deck.length ||
        deck[left] !== deck[right]) return false;
  }
  return true;
}

function blockScore(actions, elapsed) {
  const invalidInput = "블록 입력 내역을 확인할 수 없어.";
  requireResult(Array.isArray(actions) && actions.length <= 4400 &&
    actions.length <= 12 + Math.floor(elapsed / 22), invalidInput);

  let board = Array(width * height).fill(false);
  let piece = 0;
  let shape = blockShapes[pieceOrder[piece]];
  let x = 3;
  let y = 0;
  let score = 0;
  let ended = false;

  function fits(column, row, tiles = shape) {
    return tiles.every(([dx, dy]) => {
      const tileX = column + dx;
      const tileY = row + dy;
      return tileX >= 0 && tileX < width && tileY >= 0 && tileY < height &&
        !board[tileY * width + tileX];
    });
  }

  for (const action of actions) {
    requireResult(!ended, "블록 입력 내역이 종료 시점과 맞지 않아.");
    switch (action) {
      case "left":
        if (fits(x - 1, y)) x--;
        continue;
      case "right":
        if (fits(x + 1, y)) x++;
        continue;
      case "rotate": {
        const maxY = Math.max(...shape.map(([, dy]) => dy));
        const rotated = shape.map(([dx, dy]) => [maxY - dy, dx]);
        if (fits(x, y, rotated)) shape = rotated;
        continue;
      }
      case "down":
        if (fits(x, y + 1)) {
          y++;
          continue;
        }
        break;
      case "drop":
        while (fits(x, y + 1)) y++;
        break;
      default:
        requireResult(false, invalidInput);
    }

    for (const [dx, dy] of shape) board[(y + dy) * width + x + dx] = true;
    const rows = Array.from({ length: height }, (_, row) => board.slice(row * width, (row + 1) * width));
    const remaining = rows.filter(row => !row.every(Boolean));
    const removed = height - remaining.length;
    score += removed * removed * 100;
    board = [...Array(removed * width).fill(false), ...remaining.flat()];
    piece++;
    shape = blockShapes[pieceOrder[piece % pieceOrder.length]];
    x = 3;
    y = 0;
    ended = !fits(x, y);
  }

  requireResult(ended || elapsed >= limit("blocks"), "90초가 지나거나 블록이 천장에 닿으면 점수가 저장돼.");
  return score;
}

export function validateResult(attempt, input, now = Date.now()) {
  const { game, started_at, deck } = attempt;
  const started = Date.parse(started_at);
  requireResult(GAME_IDS.includes(game) && Number.isFinite(started), "도전 기록을 확인할 수 없어.");
  const elapsed = Math.max(1, now - started);
  const duration = limit(game);
  if (elapsed > duration + uploadGraceMs ||
      (game !== "blocks" && input?.outcome === "timeout" && elapsed >= duration)) {
    return { outcome: "timeout", value: null };
  }

  if (game === "blocks") {
    requireResult(input?.outcome === "score", "블록 도전을 끝낸 뒤 다시 시도해 줘.");
    return { outcome: "finished", value: blockScore(input.actions, elapsed) };
  }

  requireResult(input?.outcome === "solved", "게임을 끝낸 뒤 다시 시도해 줘.");
  const solved = game === "memory" ? validMatches(deck, input.actions) : validBoard(game, input.board, deck?.[0]);
  requireResult(solved, "완성된 게임 결과를 확인할 수 없어.");
  return { outcome: "finished", value: Math.min(elapsed, duration) };
}
