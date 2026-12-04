"use strict";
const $ = id => document.getElementById(id);
const games = [
  ["slide","슬라이드 퍼즐","🧩","#ffe8ae","정렬 · 완성 시간","빈칸 옆 조각을 눌러 움직여. 왼쪽 위부터 1~8을 차례대로 놓고 오른쪽 아래를 비우면 성공! 화살표로 빈칸을 움직일 수도 있어."],
  ["blocks","젤리 블록","🍬","#fce0ed","낙하 블록 · 90초 점수","좌우로 이동하고 회전해서 가로줄을 채워. 한 번에 여러 줄을 지우면 더 높은 점수를 받아. 방향키 또는 화면 버튼을 사용하고, 스페이스로 즉시 떨어뜨려. 블록이 천장에 닿거나 90초가 지나면 종료돼."],
  ["sudoku","미니 스도쿠","🔢","#dddfff","숫자 추리 · 완성 시간","빈칸을 고른 뒤 숫자를 입력해. 각 가로줄, 세로줄, 진한 선으로 나눈 2×2 구역에 1~4를 한 번씩 넣으면 성공! 키보드 숫자와 Backspace도 사용할 수 있어."],
  ["color","색 네모로직","🎨","#d5f4ed","색깔 추리 · 완성 시간","색을 골라 칸에 칠해. 단서의 숫자는 같은 색이 연속되는 칸 수야. 예를 들어 보라 2, 주황 1이면 보라 두 칸 뒤에 주황 한 칸이 와. 서로 다른 색은 붙어도 돼. 같은 색 덩어리 사이에는 빈칸이 필요해."],
  ["nono","노노그램","🐾","#dcf1cc","그림 추리 · 완성 시간","줄 옆 숫자는 순서대로 연속된 채움 칸의 길이야. 2 1이면 두 칸을 붙여 칠하고, 한 칸 이상 띄운 뒤 한 칸을 칠해. ×는 빈칸 표시야."],
  ["sky","스카이스크래퍼","🏙️","#dcecff","빌딩 추리 · 완성 시간","각 가로줄과 세로줄에 높이 1~4를 한 번씩 놓아. 바깥 숫자는 그 방향에서 보이는 빌딩 수야. 예를 들어 2·1·4·3을 왼쪽에서 보면 2와 4만 보여."],
  ["memory","짝꿍 카드","🦊","#ffe4d7","기억력 · 완성 시간","카드를 두 장씩 뒤집어 같은 그림을 찾아. 다르면 잠깐 보여 준 뒤 다시 뒤집혀. 여섯 쌍을 모두 찾으면 성공!"]
];
const byId = Object.fromEntries(games.map(game => [game[0], game]));
const symbols = ["🦊","🍓","⭐","🐸","🍒","🐳"];
const paints = ["#ffffff","#7852d0","#f29d40"];
const arrow = {ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]};
const slideStart = [1,3,5,4,2,8,6,7,0];
const sudoku = [1,0,0,4,0,4,1,0,2,0,4,0,0,3,0,1];
const patterns = {
  color: ["01210","12221","22222","02220","00200"].join("").split("").map(Number),
  nono: ["01110","11011","11111","01110","00100"].join("").split("").map(Number)
};
const skyAnswer = [2,1,4,3,3,4,1,2,4,2,3,1,1,3,2,4];
let user, totals, session, opened, signup = false, pendingStart = false;
let rankingRequest = 0;
const make = (tag, label, cls) => {
  const el = document.createElement(tag);
  if (label != null) el.textContent = label;
  if (cls) el.className = cls;
  return el;
};
function button(label, action, cls) {
  const el = make("button",label,cls);
  el.type = "button";
  el.addEventListener("click", action);
  return el;
}
async function api(route, body) {
  if (location.protocol === "file:") throw new Error("연습 모드야. 회원가입, 로그인, 순위표는 오락실 서버 주소에서 이용해 줘.");
  let response;
  try {
    response = await fetch("/api/" + route, body === undefined ? {} : {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    });
  } catch {
    throw new Error("오락실 서버에 연결할 수 없어. 인터넷 연결과 접속 주소를 확인해 줘.");
  }
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("오락실 API가 정상 응답을 보내지 않았어. 배포 관리자에게 알려 줘. (HTTP " + response.status + ")");
  if (!response.ok) throw new Error(data.error || "오락실 요청에 실패했어. (HTTP " + response.status + ")");
  return data;
}
function formatTime(ms) {
  return (ms / 1000).toFixed(2) + "초";
}
function account() {
  $("account").replaceChildren(...(user ? [
    make("strong",user),button("로그아웃",async () => {
      try {
        await api("logout",{});
        user = null;
        account();
        loadRanks();
      } catch (error) { $("rank-list").textContent = error.message; }
    })
  ] : [button("로그인",() => showAuth(false))]));
}
function authLabels() {
  $("auth-title").textContent = $("auth-submit").textContent = signup ? "회원가입" : "로그인";
  $("auth-toggle").textContent = signup ? "계정이 있어 · 로그인" : "처음이야 · 회원가입";
  const {password,passwordConfirmation} = $("auth-form").elements;
  password.autocomplete = signup ? "new-password" : "current-password";
  password.value = passwordConfirmation.value = "";
  $("auth-confirm-label").hidden = !signup;
  passwordConfirmation.required = signup;
  passwordConfirmation.disabled = !signup;
  $("auth-error").textContent = "";
}
function showAuth(register) {
  if ($("play").open) $("play").close();
  signup = register;
  $("auth-form").reset();
  authLabels();
  if (location.protocol === "file:") {
    const help = $("auth-server-help");
    const link = make("a","오락실 서버 열기","cta");
    link.href = "http://localhost:8080/";
    help.replaceChildren("지금은 연습 모드야. 이 컴퓨터에서 오락실 시작.cmd를 실행한 다음 아래 버튼을 눌러 줘.",make("br"),link);
    help.hidden = false;
  }
  if (!$("auth").open) $("auth").showModal();
}
$("auth-close").onclick = () => $("auth").close();
$("auth-toggle").onclick = () => { signup = !signup; authLabels(); };
$("auth-form").onsubmit = async event => {
  event.preventDefault();
  const submit = $("auth-submit");
  const {password,passwordConfirmation} = event.target.elements;
  if (signup && password.value !== passwordConfirmation.value) {
    $("auth-error").textContent = "두 비밀번호가 서로 달라. 새 비밀번호를 두 칸에 다시 입력해 줘.";
    password.value = passwordConfirmation.value = "";
    password.focus();
    return;
  }
  $("auth-error").textContent = "";
  submit.disabled = true;
  try {
    const data = await api(signup ? "register" : "login",Object.fromEntries(new FormData(event.target)));
    user = data.name;
    account();
    $("auth").close();
    event.target.reset();
    loadRanks();
  } catch (error) { $("auth-error").textContent = error.message; }
  finally { submit.disabled = false; }
};
for (const [id,title,icon,tint,kind] of games) {
  const card = button(null,() => openGame(id),"card");
  const artwork = make("span",icon,"icon");
  artwork.style.setProperty("--tint",tint);
  artwork.setAttribute("aria-hidden","true");
  const label = make("span");
  label.append(make("strong",title),make("small",kind));
  card.append(artwork,label);
  $("cards").append(card);
  $("rank-game").append(new Option(title,id));
}
async function loadRanks() {
  const request = ++rankingRequest;
  try {
    const data = await api("ranks");
    if (request !== rankingRequest) return;
    totals = data;
    drawRanks();
  } catch (error) {
    if (request === rankingRequest) $("rank-list").textContent = error.message;
  }
}
function drawRanks() {
  if (!totals) return;
  const id = $("rank-game").value;
  const rows = totals[id];
  if (!rows.length) {
    $("rank-list").replaceChildren(make("p","아직 등록된 기록이 없어."));
    return;
  }
  const table = make("table");
  const header = table.createTHead().insertRow();
  for (const title of ["등수","별명",id === "total" ? "합계" : "최고기록"]) {
    const th = make("th",title);
    th.scope = "col";
    header.append(th);
  }
  const tbody = table.createTBody();
  const display = id === "total" ? rows : rows.slice(0,10);
  const mine = rows.find(row => row.name === user);
  if (mine && !display.includes(mine)) display.push(mine);
  for (const item of display) {
    const row = tbody.insertRow();
    if (item.name === user) row.className = "mine";
    for (const value of [item.rank,item.name,id === "total" || id === "blocks" ? item.value + "점" : formatTime(item.value)]) row.insertCell().textContent = value;
  }
  $("rank-list").replaceChildren(table);
  if (mine && id !== "total") $("rank-list").append(make("p","내 종목 점수 " + Math.min(mine.rank,11) + "점"));
}
$("refresh").onclick = loadRanks;
$("rank-game").onchange = drawRanks;
account();
api("me").then(data => { user = data.name; account(); drawRanks(); }).catch(() => {});
loadRanks();

function openGame(id) {
  opened = id;
  $("game-title").textContent = byId[id][1];
  $("game-help").textContent = byId[id][5];
  $("play").showModal();
  showGameMenu();
}
function showGameMenu() {
  $("status").textContent = "";
  $("board").replaceChildren();
  $("game-message").textContent = "";
  $("game-actions").replaceChildren(
    button("연습하기",() => start(false)),
    button(user ? "공식 도전" : "로그인하고 도전",() => user ? start(true) : showAuth(false),"primary")
  );
}
$("play-close").onclick = () => $("play").close();
$("play").addEventListener("close",() => {
  if (!session) return;
  const current = session;
  session = null;
  clearInterval(current.timer);
  if (current.ticket && !current.ended) api("abandon",{ticket:current.ticket}).catch(() => {});
});
async function start(official) {
  if (pendingStart) return;
  pendingStart = true;
  const id = opened;
  const origin = $("game-actions").firstChild;
  let ticket, deck, puzzle;
  try {
    if (official) ({ticket,deck,puzzle} = await api("start",{game:id}));
    if (!$("play").open || opened !== id || origin !== $("game-actions").firstChild) {
      if (ticket) await api("abandon",{ticket});
      return;
    }
    session = {id,ticket,deck,puzzle,started:performance.now(),limit:id === "blocks" ? 90000 : 300000, active:-1,tool:1,ended:false};
    $("game-actions").replaceChildren();
    $("game-message").textContent = "";
    initGame(session);
    tick();
    if (!session.ended) session.timer = setInterval(tick,100);
  } catch (error) { if ($("play").open && opened === id) $("game-message").textContent = error.message; }
  finally { pendingStart = false; }
}
function tick() {
  const g = session;
  if (!g || g.ended) return;
  const elapsed = performance.now() - g.started;
  const seconds = Math.ceil(Math.max(0,g.limit-elapsed)/1000);
  $("status").textContent = (g.ticket ? "공식 도전" : "연습") + " · " + Math.floor(seconds/60) + ":" + String(seconds%60).padStart(2,"0") + (g.id === "blocks" ? " · " + g.score + "점" : "");
  if (elapsed >= g.limit) {
    finish(g.id === "blocks" ? "score" : "timeout");
  } else if (g.id === "blocks" && elapsed >= g.nextDrop) {
    g.nextDrop += 580;
    performBlock(g,"down");
  }
}
async function finish(outcome) {
  const g = session;
  if (!g || g.ended) return;
  g.ended = true;
  clearInterval(g.timer);
  const elapsed = Math.round(performance.now() - g.started);
  g.cells.forEach(cell => { if (cell.tagName === "BUTTON") cell.disabled = true; });
  $("board").querySelectorAll("button").forEach(el => { el.disabled = true; });
  const label = outcome === "timeout" ? "시간 종료!" : g.id === "blocks" ? g.score + "점!" : "성공! " + formatTime(elapsed);
  $("game-message").textContent = label;
  if (g.ticket) {
    try {
      const result = await api("finish",{ticket:g.ticket,outcome,board:g.values,actions:g.log});
      if (session === g) $("game-message").textContent = label + (result.value != null && outcome !== "timeout" ? " 공식 기록 " + (g.id === "blocks" ? result.value + "점" : formatTime(result.value)) : " 도전 내역을 저장했어.");
      loadRanks();
    } catch (error) {
      if (session === g) $("game-message").textContent = label + " " + error.message;
    }
  }
  if (session === g) $("game-actions").replaceChildren(button("다시 고르기",() => { session = null; showGameMenu(); }));
}
function grid(cols, cls = "") {
  const el = make("div",null,"grid " + cls);
  el.style.setProperty("--cols",cols);
  $("board").append(el);
  return el;
}
function cell(g,el,i,action) {
  const control = button("",() => { if (session === g && !g.ended) action(i); });
  control.setAttribute("aria-label",(i+1) + "번 칸");
  g.cells[i] = control;
  el.append(control);
}
function toolrow(items) {
  const el = make("div",null,"toolrow");
  for (const [label,callback] of items) el.append(button(label,callback));
  $("board").append(el);
  return el;
}
function shuffle(values) {
  for (let i=values.length-1;i>0;i--) {
    const j = Math.floor(Math.random()*(i+1));
    [values[i],values[j]] = [values[j],values[i]];
  }
  return values;
}
function initGame(g) {
  $("board").replaceChildren();
  g.cells = [];
  if (g.id === "blocks") {
    initBlocks(g);
  } else if (g.id === "slide") {
    g.values = g.puzzle?.slice() ?? (g.ticket ? slideStart.slice() : [1,2,3,5,0,6,4,7,8]);
    const el = grid(3);
    g.values.forEach((_,i) => cell(g,el,i,j => slide(g,j)));
    renderCells(g);
  } else if (g.id === "memory") {
    g.deck = g.deck ? g.deck.map(i => symbols[i]) : shuffle([...symbols,...symbols]);
    g.values = Array(12).fill(0);
    g.log = [];
    g.first = -1;
    g.wait = false;
    const el = grid(4);
    g.values.forEach((_,i) => cell(g,el,i,j => flip(g,j)));
    renderCells(g);
  } else if (patterns[g.id]) {
    initPicture(g);
  } else {
    initNumbers(g);
  }
}
function slide(g,i) {
  const blank = g.values.indexOf(0);
  if (Math.abs(i%3-blank%3)+Math.abs(Math.floor(i/3)-Math.floor(blank/3)) !== 1) return;
  [g.values[i],g.values[blank]] = [g.values[blank],g.values[i]];
  renderCells(g);
  if (g.values.join("") === "123456780") finish("solved");
}
function flip(g,i) {
  if (g.wait || g.values[i]) return;
  g.values[i] = 1;
  renderCells(g);
  if (g.first === -1) { g.first = i; return; }
  const first = g.first;
  g.first = -1;
  if (g.deck[i] === g.deck[first]) {
    g.values[i] = g.values[first] = 2; g.log.push(first,i);
    renderCells(g);
    if (g.values.every(value => value === 2)) finish("solved");
  } else {
    g.wait = true;
    setTimeout(() => {
      if (session !== g || g.ended) return;
      g.values[i] = g.values[first] = 0;
      g.wait = false;
      renderCells(g);
    },660);
  }
}
function lines(values,n) {
  const line = (i,stride) => Array.from({length:n},(_,j) => values[i + j*stride]);
  return [Array.from({length:n},(_,i) => line(i*n,1)),Array.from({length:n},(_,i) => line(i,n))];
}
function runs(line) {
  const groups = [];
  let previous = 0;
  for (const raw of line) {
    const value = Math.max(0,raw);
    if (value && value === previous) groups.at(-1)[1]++;
    else if (value) groups.push([value,1]);
    previous = value;
  }
  return groups;
}
function pictureClue(groups,color,vertical) {
  const el = make("span",null,"clue" + (vertical ? " vertical" : ""));
  for (const [value,count] of groups) {
    const mark = make("span",String(count));
    if (color) {
      mark.style.color = value === 1 ? "#633bb4" : "#955000";
      mark.textContent = (value === 1 ? "●" : "◆") + count;
      mark.setAttribute("aria-label",(value === 1 ? "보라 " : "주황 ") + count);
    }
    el.append(mark);
  }
  if (!el.childNodes.length) el.textContent = "0";
  return el;
}
function initPicture(g) {
  const picture = g.ticket ? patterns[g.id] : patterns[g.id].slice().reverse();
  const clues = g.puzzle ?? lines(picture,5).map(group => group.map(runs));
  const [rows,cols] = clues;
  const target = JSON.stringify(clues);
  const color = g.id === "color";
  g.values = Array(25).fill(0);
  const el = grid(6);
  el.append(make("span"));
  cols.forEach(col => el.append(pictureClue(col,color,true)));
  rows.forEach((row,r) => {
    el.append(pictureClue(row,color,false));
    for (let c=0;c<5;c++) cell(g,el,r*5+c,i => {
      g.values[i] = g.values[i] === g.tool ? 0 : g.tool;
      renderCells(g);
      if (JSON.stringify(lines(g.values,5).map(group => group.map(runs))) === target) finish("solved");
    });
  });
  const options = color ? [["보라",1],["주황",2],["빈칸 ×",-1]] : [["채우기",1],["빈칸 ×",-1]];
  g.tools = toolrow(options.map(([label,value]) => [label,() => { g.tool = value; renderCells(g); }]));
  renderCells(g);
}
function visible(line) {
  let count = 0, highest = 0;
  for (const height of line) if (height > highest) { highest = height; count++; }
  return count;
}
function towerClues(values) {
  const [rows,cols] = lines(values,4);
  return [rows.map(visible),cols.map(visible),rows.map(row => visible(row.slice().reverse())),cols.map(col => visible(col.slice().reverse()))];
}
function initNumbers(g) {
  const sky = g.id === "sky";
  if (sky) g.clues = g.puzzle ?? towerClues(g.ticket ? skyAnswer : skyAnswer.slice().reverse());
  else g.givens = g.puzzle ?? (g.ticket ? sudoku : sudoku.map(n => n ? 5-n : 0));
  g.values = sky ? Array(16).fill(0) : g.givens.slice();
  const el = grid(sky ? 6 : 4);
  const [left,top,right,bottom] = g.clues ?? [];
  const clue = value => el.append(make("span",value,"clue"));
  if (sky) { clue(""); top.forEach(clue); clue(""); }
  for (let r=0;r<4;r++) {
    if (sky) clue(left[r]);
    for (let c=0;c<4;c++) {
      const i = r*4+c;
      cell(g,el,i,j => { g.active = j; renderCells(g); });
      if (!sky) {
        if (c===1) g.cells[i].classList.add("bold-r");
        if (r===1) g.cells[i].classList.add("bold-b");
        if (g.givens[i]) g.cells[i].classList.add("given");
      }
    }
    if (sky) clue(right[r]);
  }
  if (sky) { clue(""); bottom.forEach(clue); clue(""); }
  toolrow([1,2,3,4,0].map(value => [value || "지우기",() => number(g,value)]));
  renderCells(g);
}
function number(g,value) {
  if (g.active < 0 || (g.id === "sudoku" && g.givens[g.active])) return;
  g.values[g.active] = value;
  renderCells(g);
  const [rows,cols] = lines(g.values,4);
  const complete = line => line.every(Boolean) && new Set(line).size === 4;
  if (![...rows,...cols].every(complete)) return;
  if (g.id === "sudoku") {
    if ([0,2,8,10].every(i => complete([g.values[i],g.values[i+1],g.values[i+4],g.values[i+5]]))) finish("solved");
  } else if (JSON.stringify(towerClues(g.values)) === JSON.stringify(g.clues)) finish("solved");
}
function renderCells(g) {
  g.cells.forEach((el,i) => {
    const value = g.values[i];
    let label = value || "";
    let background = "";
    if (patterns[g.id]) {
      label = value < 0 ? "×" : g.id === "color" && value > 0 ? (value === 1 ? "●" : "◆") : "";
      if (value > 0) background = paints[value];
      el.style.color = value > 0 && g.id === "color" ? (value === 1 ? "#fff" : "#382344") : "";
    }
    if (g.id === "memory") {
      label = value ? g.deck[i] : "?";
      background = value === 2 ? "#d3f6d9" : value ? "#fff4cc" : "#e9dcff";
    }
    if (g.id === "slide" && !value) background = "#e9dcff";
    el.textContent = label;
    el.style.background = background;
    el.classList.toggle("active",g.active === i);
    el.setAttribute("aria-label",(i+1) + "번 칸 " + (label || (value > 0 ? "채움" : "비어 있음")));
  });
  if (g.tools) Array.from(g.tools.children).forEach((el,i) => {
    const selected = (i === g.tools.children.length-1 ? -1 : i+1) === g.tool;
    el.classList.toggle("active",selected);
    el.setAttribute("aria-pressed",selected);
  });
}
const shapes = [[[0,0],[1,0],[0,1]],[[0,0],[1,0],[2,0]],[[0,0],[0,1]],[[0,0],[1,0],[1,1],[2,1]],[[0,0],[1,0],[2,0],[1,1]]];
const blockColors = ["#bb92ff","#ff8fbd","#ffce57","#77dccc","#88aef8"];
const BW = 8, BH = 13;
function initBlocks(g) {
  g.field = Array(BW*BH).fill(0);
  g.score = 0;
  g.piece = 0;
  g.log = [];
  g.nextDrop = 580;
  const el = grid(BW,"blocks");
  el.setAttribute("aria-label","젤리 블록 게임판");
  for (let i=0;i<g.field.length;i++) {
    const square = make("span",null,"block");
    g.cells.push(square);
    el.append(square);
  }
  toolrow([["◀","left"],["회전","rotate"],["▶","right"],["▼","down"],["내리기","drop"]].map(([label,action]) => [label,() => performBlock(g,action)]));
  spawn(g);
  renderBlocks(g);
}
function spawn(g) {
  g.kind = [0,1,2,4,3,1,0,2,3,4][g.piece++%10];
  g.shape = shapes[g.kind];
  g.x = 3;
  g.y = 0;
  if (!fits(g,g.x,g.y,g.shape)) finish("score");
}
function fits(g,x,y,shape) {
  return shape.every(([a,b]) => x+a>=0 && x+a<BW && y+b>=0 && y+b<BH && !g.field[(y+b)*BW+x+a]);
}
function lock(g) {
  for (const [a,b] of g.shape) g.field[(g.y+b)*BW+g.x+a] = g.kind+1;
  const remaining = Array.from({length:BH},(_,r) => g.field.slice(r*BW,(r+1)*BW));
  const kept = remaining.filter(row => !row.every(Boolean));
  const removed = BH - kept.length;
  g.score += removed*removed*100;
  g.field = [...Array(removed*BW).fill(0),...kept.flat()];
  spawn(g);
}
function performBlock(g,action) {
  if (g.ended) return;
  g.log.push(action);
  if (action === "rotate") {
    const rotation = g.shape.map(([x,y]) => [-y,x]);
    const minX = Math.min(...rotation.map(([x]) => x));
    const normalized = rotation.map(([x,y]) => [x-minX,y]);
    if (fits(g,g.x,g.y,normalized)) g.shape = normalized;
  } else if (action === "left" || action === "right") {
    const x = g.x + (action === "left" ? -1 : 1);
    if (fits(g,x,g.y,g.shape)) g.x = x;
  } else if (action === "drop") {
    while (fits(g,g.x,g.y+1,g.shape)) g.y++;
    lock(g);
  } else if (fits(g,g.x,g.y+1,g.shape)) {
    g.y++;
  } else {
    lock(g);
  }
  renderBlocks(g);
}
function renderBlocks(g) {
  const display = g.field.slice();
  for (const [a,b] of g.shape) display[(g.y+b)*BW+g.x+a] = g.kind+1;
  g.cells.forEach((el,i) => { el.style.background = display[i] ? blockColors[display[i]-1] : ""; });
}
document.addEventListener("keydown",event => {
  const g = session;
  if (!g || g.ended || !$("play").open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (g.id === "blocks") {
    const action = {ArrowLeft:"left",ArrowRight:"right",ArrowUp:"rotate",ArrowDown:"down"," ":"drop"}[event.key];
    if (action) { event.preventDefault(); performBlock(g,action); }
  } else if (g.id === "slide" && arrow[event.key]) {
    event.preventDefault();
    const blank = g.values.indexOf(0);
    const [r,c] = arrow[event.key];
    const x = blank%3+c, y = Math.floor(blank/3)+r;
    if (x>=0 && x<3 && y>=0 && y<3) slide(g,y*3+x);
  } else if (g.id === "sudoku" || g.id === "sky") {
    if (/^[1-4]$/.test(event.key) || event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault(); number(g,Number(event.key)||0);
    } else if (arrow[event.key]) {
      event.preventDefault();
      const [r,c] = arrow[event.key];
      const selected = Math.max(0,g.active);
      const x = Math.max(0,Math.min(3,selected%4+c));
      const y = Math.max(0,Math.min(3,Math.floor(selected/4)+r));
      g.active = y*4+x;
      renderCells(g);
      g.cells[g.active].focus();
    }
  }
});
