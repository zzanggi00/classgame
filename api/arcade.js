import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { database, DbError, rpc, table } from "../lib/supabase.mjs";
import { GAME_IDS, makeDeck, validateResult } from "../lib/game-results.mjs";
import { choosePuzzle, hasPuzzle, puzzleCount, puzzleFor } from "../lib/puzzles.mjs";

const derive = promisify(scrypt);
const sessionSeconds = 12 * 60 * 60;
const secureCookie = process.env.VERCEL_ENV !== "development";
const cookieName = secureCookie ? "__Host-arcade_session" : "arcade_session";
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const ticketPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const postRoutes = ["register", "login", "logout", "start", "finish", "abandon"];
const dummySalt = Buffer.alloc(16);

function requireValue(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function json(response, status, data) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(JSON.stringify(data));
}

function requestData(request) {
  const type = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  requireValue(type === "application/json", 415, "요청 형식을 확인해 줘.");
  requireValue(!(Number(request.headers["content-length"]) > 65536), 413, "요청이 너무 커.");
  requireValue(request.headers["sec-fetch-site"] !== "cross-site", 403, "오락실 주소에서 다시 시도해 줘.");
  const origin = request.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch {}
    requireValue(host && host === request.headers.host, 403, "오락실 주소에서 다시 시도해 줘.");
  }
  const data = request.body;
  requireValue(data && typeof data === "object" && !Array.isArray(data), 400, "요청 형식을 확인해 줘.");
  requireValue(Buffer.byteLength(JSON.stringify(data)) <= 65536, 413, "요청이 너무 커.");
  return data;
}

function requestTokenHash(request) {
  const token = request.cookies?.[cookieName];
  return typeof token === "string" && tokenPattern.test(token)
    ? createHash("sha256").update(token).digest("hex") : null;
}

function setCookie(response, token, age) {
  response.setHeader("Set-Cookie",
    cookieName + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + age +
    (secureCookie ? "; Secure" : ""));
}

async function signedInUser(tokenHash) {
  if (!tokenHash) return null;
  const [session] = await database(table("arcade_sessions", {
    select: "account:arcade_accounts(id,name)",
    token_hash: "eq." + tokenHash,
    expires_at: "gt." + new Date().toISOString(),
    limit: "1"
  }));
  return session?.account ?? null;
}

async function authAllowed(request, nameKey) {
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  requireValue(secret?.startsWith("sb_secret_"), 503, "오락실 서버의 데이터베이스 설정이 필요해.");
  const client = request.headers["x-forwarded-for"] ?? request.socket?.remoteAddress ?? "unknown";
  const digest = value => createHmac("sha256", secret).update(value).digest("hex");
  const allowed = await rpc("arcade_auth_allowed", {
    p_client: digest("client:" + client),
    p_name_key: digest("name:" + nameKey)
  });
  requireValue(allowed === true, 429, "가입 또는 로그인 시도가 너무 많아. 잠시 후 다시 시도해 줘.");
}

async function passwordHash(password, salt) {
  return derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

async function authenticate(request, response, data, register) {
  const name = typeof data.name === "string" ? data.name.trim().normalize("NFKC") : "";
  const password = data.password;
  requireValue(name.length > 0 && name.length <= 20 && !/\p{C}/u.test(name), 400, "별명을 확인해 줘.");
  requireValue(typeof password === "string" && password.length > 0 && password.length <= 128,
    400, "비밀번호를 확인해 줘.");
  if (register) {
    requireValue(password === data.passwordConfirmation, 400, "두 비밀번호가 서로 달라. 새 비밀번호를 두 칸에 다시 입력해 줘.");
    requireValue(password.length >= 8, 400, "온라인에서는 오락실 전용 비밀번호를 8자 이상으로 정해 줘.");
  }
  const nameKey = name.toLowerCase().normalize("NFKC");
  await authAllowed(request, nameKey);
  let account;
  if (register) {
    const salt = randomBytes(16);
    const hash = await passwordHash(password, salt);
    try {
      [account] = await database(table("arcade_accounts", { select: "id,name" }), {
        method: "POST", returning: true,
        data: { name, name_key: nameKey, salt: salt.toString("hex"), hash: hash.toString("hex") }
      });
    } catch (error) {
      if (error instanceof DbError && error.code === "23505") {
        requireValue(false, 409, "이미 쓰고 있는 별명이야. 다른 별명을 적어 줘.");
      }
      throw error;
    }
  } else {
    [account] = await database(table("arcade_accounts", {
      select: "id,name,salt,hash", name_key: "eq." + nameKey, limit: "1"
    }));
    const hash = await passwordHash(password, account ? Buffer.from(account.salt, "hex") : dummySalt);
    const stored = account ? Buffer.from(account.hash, "hex") : Buffer.alloc(32);
    const match = hash.length === stored.length && timingSafeEqual(hash, stored);
    requireValue(account && match, 401, "별명이나 비밀번호를 확인해 줘.");
  }
  const token = randomBytes(32).toString("base64url");
  await database("arcade_sessions", {
    method: "POST",
    data: {
      token_hash: createHash("sha256").update(token).digest("hex"),
      user_id: account.id,
      expires_at: new Date(Date.now() + sessionSeconds * 1000).toISOString()
    }
  });
  setCookie(response, token, sessionSeconds);
  return { name: account.name };
}

async function finishAttempt(user, data, abandon, now) {
  requireValue(typeof data.ticket === "string" && ticketPattern.test(data.ticket), 404, "도전 기록을 찾을 수 없어.");
  const filters = { ticket: "eq." + data.ticket, user_id: "eq." + user.id };
  const [attempt] = await database(table("arcade_attempts", {
    ...filters, select: "game,started_at,outcome,value,deck"
  }));
  requireValue(attempt, 404, "도전 기록을 찾을 수 없어.");
  if (attempt.outcome !== "started") return { value: attempt.value, outcome: attempt.outcome };

  const result = abandon ? { outcome: "abandoned", value: null } : validateResult(attempt, data, now);
  const [saved] = await database(table("arcade_attempts", {
    ...filters, outcome: "eq.started", select: "outcome,value"
  }), {
    method: "PATCH", returning: true,
    data: { ...result, finished_at: new Date(Math.max(now, Date.parse(attempt.started_at))).toISOString() }
  });
  if (saved) return saved;
  const [existing] = await database(table("arcade_attempts", { ...filters, select: "outcome,value" }));
  return existing;
}

async function startAttempt(user, game) {
  requireValue(GAME_IDS.includes(game), 400, "게임을 다시 골라 줘.");
  let deck = game === "memory" ? makeDeck() : null;
  if (hasPuzzle(game)) {
    const recent = await database(table("arcade_attempts", {
      user_id: "eq." + user.id,
      game: "eq." + game,
      select: "deck",
      order: "started_at.desc",
      limit: String(puzzleCount(game) - 1)
    }));
    // The existing per-attempt array stores the memory deck or one puzzle ID.
    deck = [choosePuzzle(game, recent.map(attempt => attempt.deck?.[0]))];
  }
  const result = await rpc("arcade_start", {
    p_user: user.id, p_game: game, p_ticket: randomUUID(), p_deck: deck
  });
  requireValue(!result.error, result.status, result.error);
  return {
    ticket: result.ticket,
    deck: game === "memory" ? result.deck : null,
    puzzle: hasPuzzle(game) ? puzzleFor(game, result.deck[0]).question : null
  };
}

export default async function handler(request, response) {
  const now = Date.now();
  try {
    const url = new URL(request.url, "http://localhost");
    const directRoute = url.pathname.split("/").at(-1);
    const action = directRoute === "arcade" ? request.query?.action ?? url.searchParams.get("action") : directRoute;
    const read = action === "me" || action === "ranks";
    requireValue(read || postRoutes.includes(action), 404, "페이지를 찾을 수 없어.");
    requireValue(request.method === (read ? "GET" : "POST"), 405, "지원하지 않는 요청이야.");
    const data = read ? null : requestData(request);
    if (action === "register" || action === "login") {
      return json(response, 200, await authenticate(request, response, data, action === "register"));
    }

    const tokenHash = requestTokenHash(request);
    if (action === "logout") {
      if (tokenHash) await database(table("arcade_sessions", { token_hash: "eq." + tokenHash }), { method: "DELETE" });
      setCookie(response, "", 0);
      return json(response, 200, { ok: true });
    }
    const user = await signedInUser(tokenHash);
    if (action === "me") return json(response, 200, { name: user?.name ?? null });
    requireValue(user, 401, action === "ranks" ? "로그인하면 오락실 순위표를 볼 수 있어." : "먼저 로그인해 줘.");
    if (action === "ranks") return json(response, 200, await rpc("arcade_ranks", { p_user: user.id }));
    if (action === "start") return json(response, 200, await startAttempt(user, data.game));
    return json(response, 200, await finishAttempt(user, data, action === "abandon", now));
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status === 500) console.error("Arcade request failed", error.name, error.code ?? error.cause?.code ?? "");
    return json(response, status, {
      error: status === 500 ? "오락실 서버에 오류가 생겼어. 잠시 후 다시 시도해 줘." : error.message
    });
  }
}
