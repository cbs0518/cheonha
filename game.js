'use strict';
/* 천하쟁패 — 삼국지 테마 정체 숨김 카드 배틀 (오리지널 규칙) */

const $ = (s) => document.querySelector(s);
const rand = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IN_BROWSER = typeof window !== 'undefined';
/** 게임 버전. 올릴 때마다 sw.js 의 VERSION(cheonha-vNN)과 같은 숫자로 함께 올린다.
 *  온라인 방은 방장과 버전이 같아야 들어갈 수 있다 (규칙·통신이 바뀌었을 수 있으므로) */
const APP_VERSION = 'v117';

let G = null;
let uid = 0;
let gameToken = 0;

/* ───────── 설정 ───────── */

const SETTINGS_KEY = 'cheonha-settings';
const settings = Object.assign({ sound: true, music: true, timer: 45, speed: 'normal' }, loadSettings());
// 예전 '빠르게' 설정은 새 속도 단계로 옮긴다
if (settings.fast !== undefined) { if (settings.fast) settings.speed = 'vfast'; delete settings.fast; }
/** 연출 속도: 값은 연출·대기 시간에 곱하는 배수 (클수록 느리다) */
const SPEEDS = [
  { id: 'slow', name: '느리게', mul: 2 },
  { id: 'normal', name: '보통', mul: 1.5 },
  { id: 'fast', name: '빠르게', mul: 1 },
  { id: 'vfast', name: '매우 빠르게', mul: 0.55 },
];
const speedOf = (id) => SPEEDS.find((x) => x.id === id) || SPEEDS[1];
function speedMul() {
  // 참가자는 방장이 정한 속도를 따른다
  if (globalThis.NET && globalThis.NET.role === 'guest' && typeof G === 'object' && G && G.spd) return G.spd;
  return speedOf(settings.speed).mul;
}
function applySpeed() { globalThis.ANIM_SPEED = speedMul(); }
const speedSeg = () => `<div class="seg spd">${SPEEDS.map((x) => `<button data-spd="${x.id}" class="${x.id === settings.speed ? 'on' : ''}">${x.name}</button>`).join('')}</div>`;
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (e) { return {}; }
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* 저장 못 해도 진행 */ }
}

function pace() {
  let m = speedMul();
  // 사람이 모두 쓰러지면 남은 싸움은 빨리 돌린다
  if (G && G.players && G.players.every((p) => p.ctrl === 'ai' || !p.alive)) m *= 0.4;
  return m;
}

/* ───────── 온라인 역할 ─────────
 * 방장(또는 혼자 하기)은 게임을 직접 돌리고, 참가자는 방장이 보낸 상태를 그리기만 한다.
 * p.ctrl: 'local'(이 기기의 사람) · 'remote'(다른 폰의 사람) · 'ai'
 * p.isHuman: 이 기기에서 보는 사람(나) 여부 — 화면 표시용 */
const NETW = () => (IN_BROWSER ? globalThis.NET : null);
const isGuest = () => { const N = NETW(); return !!(N && N.role === 'guest'); };
const isHostOnline = () => { const N = NETW(); return !!(N && N.role === 'host'); };
const meP = () => G.players.find((p) => p.isHuman) || G.players[0];
// 게임이 새로 시작되면 이전 판의 진행 흐름이 대기에서 깨어날 때 중단되도록 한다
const sleep = (ms) => {
  const t = gameToken;
  return new Promise((r, j) => setTimeout(() => (t === gameToken ? r() : j(new Aborted())), ms * pace()));
};

/* ───────── 데이터 ───────── */

const CARDS = {
  slash:    { name: '베기',   type: 'basic',  han: '斬', short: '사거리 안 1명 공격', desc: '사거리 안의 한 명을 공격합니다. 상대는 막기로 막을 수 있습니다. 턴마다 1번만 쓸 수 있습니다.' },
  dodge:    { name: '막기',   type: 'basic',  han: '閃', short: '공격을 막는다',     desc: '베기나 화공을 받았을 때 내서 막습니다. 직접 사용할 수는 없습니다.' },
  herb:     { name: '약초',   type: 'basic',  han: '藥', short: '체력 +1',          desc: '체력을 1 회복합니다. 쓰러질 때 손에 있으면 자동으로 사용됩니다.' },
  feast:    { name: '연회',   type: 'tactic', han: '宴', short: '모두 체력 +1',      desc: '살아 있는 모든 사람이 체력을 1 회복합니다.' },
  fire:     { name: '화공',   type: 'tactic', han: '火', short: '전원 막기 or 피해', desc: '나를 뺀 모두가 막기를 내야 합니다. 못 내면 피해 1.' },
  ambush:   { name: '기습',   type: 'tactic', han: '伏', short: '전원 베기 or 피해', desc: '나를 뺀 모두가 베기를 내야 합니다. 못 내면 피해 1.' },
  duel:     { name: '일기토', type: 'tactic', han: '鬪', short: '번갈아 베기 대결',  desc: '아무나 한 명을 지목합니다. 상대부터 번갈아 베기를 내고, 먼저 못 낸 쪽이 피해 1. 베기 횟수 제한과 무관합니다.' },
  supply:   { name: '군량',   type: 'tactic', han: '糧', short: '2장 뽑기',          desc: '카드를 2장 뽑습니다.' },
  kurou:    { name: '고육계', type: 'tactic', han: '苦', short: '체력 1 잃고 3장',   desc: '내 체력을 1 잃고 카드를 3장 뽑습니다. 체력이 1이면 쓸 수 없습니다.' },
  levy:     { name: '징발',   type: 'tactic', han: '徵', short: '3장 뽑고 2장 버림', desc: '카드를 3장 뽑은 뒤, 손패 2장을 골라 버립니다.' },
  tuntian:  { name: '둔전',   type: 'tactic', han: '屯', short: '다음 턴에 3장',      desc: '내 앞에 깔아 둡니다. 다음 내 턴이 시작될 때 카드를 3장 뽑습니다. 그 사이 탈취·교란당하면 날아갑니다.' },
  steal:    { name: '탈취',   type: 'tactic', han: '奪', short: '거리1 카드 강탈',    desc: '거리 1 이내 한 명의 카드(손패·장비) 1장을 무작위로 빼앗습니다.' },
  sabotage: { name: '교란',   type: 'tactic', han: '亂', short: '카드 1장 파괴',      desc: '아무나 한 명의 카드(손패·장비) 1장을 무작위로 버리게 합니다.' },
  sword:    { name: '환도',   type: 'equip', slot: 'weapon', range: 2, han: '刀', short: '무기 · 사거리 2', desc: '무기. 사거리가 2가 됩니다.' },
  spear:    { name: '장창',   type: 'equip', slot: 'weapon', range: 3, han: '槍', short: '무기 · 사거리 3', desc: '무기. 사거리가 3이 됩니다.' },
  bow:      { name: '강궁',   type: 'equip', slot: 'weapon', range: 4, han: '弓', short: '무기 · 사거리 4', desc: '무기. 사거리가 4가 됩니다.' },
  crossbow: { name: '연노',   type: 'equip', slot: 'weapon', range: 1, han: '弩', short: '무기 · 베기 무제한', desc: '무기. 사거리 1이지만 베기를 턴마다 횟수 제한 없이 쓸 수 있습니다.' },
  armor:    { name: '철갑',   type: 'equip', slot: 'armor', han: '鐵', short: '베기 35% 자동 방어', desc: '갑옷. 베기를 받을 때 35% 확률로 자동으로 막습니다.' },
  rattan:   { name: '등갑',   type: 'equip', slot: 'armor', han: '藤', short: '베기·기습 50% 방어, 화공 +1', desc: '갑옷. 베기와 기습을 50% 확률로 자동으로 막습니다. 대신 화공에 맞으면 피해가 1 늘어납니다.' },
  scale:    { name: '어린갑', type: 'equip', slot: 'armor', han: '鱗', short: '큰 피해를 1로',      desc: '갑옷. 한 번에 2 이상의 피해를 받으면 1로 줄입니다.' },
  mingguang:{ name: '명광개', type: 'equip', slot: 'armor', han: '光', short: '최대 체력 +1',       desc: '갑옷. 끼고 있는 동안 최대 체력이 1 늘어납니다(낄 때 체력도 +1). 벗거나 빼앗기면 원래대로 돌아갑니다.' },
  horse:    { name: '전마',   type: 'equip', slot: 'horse', han: '馬', short: '내게 오는 거리 +1', desc: '말. 다른 사람이 나를 볼 때 거리가 1 늘어납니다.' },
  scout:    { name: '척후',   type: 'equip', slot: 'scout', han: '斥', short: '내가 보는 거리 -1', desc: '정찰. 내가 다른 사람을 볼 때 거리가 1 줄어듭니다.' },
};

const DECK_LIST = {
  slash: 30, dodge: 15, herb: 8, feast: 2, fire: 2, ambush: 3, duel: 3, supply: 2, kurou: 1, levy: 1, tuntian: 1,
  steal: 4, sabotage: 4, sword: 2, spear: 1, bow: 1, crossbow: 2, armor: 1, rattan: 1, scale: 1, mingguang: 1, horse: 2, scout: 2,
};

const HEROES = [
  { id: 'liubei',     name: '유비',   glyph: '備', faction: '촉', hp: 4, skill: '덕망', desc: '내 턴이 끝날 때 손패가 체력보다 적으면 카드 1장을 뽑습니다.', last: '인덕', lastDesc: '손패를 모두 다음 사람에게 넘깁니다.' },
  { id: 'guanyu',     name: '관우',   glyph: '羽', faction: '촉', hp: 4, skill: '의기', desc: '일기토에서 상대는 매번 베기를 2장씩 내야 합니다.', last: '청룡', lastDesc: '나를 쓰러뜨린 사람의 무기를 부숩니다.' },
  { id: 'zhangfei',   name: '장비',   glyph: '飛', faction: '촉', hp: 4, skill: '격노', desc: '피해를 받을 때마다 다음 내 턴에 베기를 1번 더 쓸 수 있습니다.', last: '노호', lastDesc: '나를 쓰러뜨린 사람에게 피해 1.' },
  { id: 'zhaoyun',    name: '조운',   glyph: '雲', faction: '촉', hp: 4, skill: '철벽', desc: '막기를 낼 때마다 카드 1장을 뽑습니다.', last: '충절', lastDesc: '군주의 체력을 1 회복합니다.' },
  { id: 'zhuge',      name: '제갈량', glyph: '亮', faction: '촉', hp: 3, skill: '팔진', desc: '화공과 기습의 피해를 받지 않습니다.', last: '칠성', lastDesc: '나를 쓰러뜨린 사람의 손패 2장을 무작위로 버리게 합니다.' },
  { id: 'huangzhong', name: '황충',   glyph: '忠', faction: '촉', hp: 4, skill: '명궁', desc: '사거리가 항상 1 더 깁니다.', last: '노익장', lastDesc: '다음 사람이 카드 2장을 뽑습니다.' },
  { id: 'caocao',     name: '조조',   glyph: '操', faction: '위', hp: 4, skill: '패도', desc: '베기로 피해를 주면 대상의 카드 1장을 무작위로 빼앗습니다.', last: '간웅', lastDesc: '나를 뺀 모두가 손패 1장을 무작위로 버립니다.' },
  { id: 'simayi',     name: '사마의', glyph: '懿', faction: '위', hp: 3, skill: '간파', desc: '탈취와 교란의 대상이 되지 않습니다.', last: '폭로', lastDesc: '나를 쓰러뜨린 사람의 정체를 모두에게 공개합니다.' },
  { id: 'zhangliao',  name: '장료',   glyph: '遼', faction: '위', hp: 4, skill: '선봉', desc: '턴 시작 시 카드를 1장 더 뽑습니다(총 3장).', last: '위진', lastDesc: '나를 쓰러뜨린 사람의 손패에서 베기를 모두 버리게 합니다.' },
  { id: 'sunquan',    name: '손권',   glyph: '權', faction: '오', hp: 4, skill: '수성', desc: '손패 한도가 2 늘어납니다.', last: '강동', lastDesc: '오나라 장수가 모두 체력 1 회복합니다. 없으면 다음 사람이 2장 뽑습니다.' },
  { id: 'zhouyu',     name: '주유',   glyph: '瑜', faction: '오', hp: 3, skill: '화계', desc: '내가 쓴 화공의 피해가 2가 됩니다.', last: '적벽', lastDesc: '살아 있는 무작위 두 명에게 피해 1.' },
  { id: 'luxun',      name: '육손',   glyph: '遜', faction: '오', hp: 3, skill: '지략', desc: '계략 카드를 쓸 때마다 카드 1장을 뽑습니다.', last: '화소', lastDesc: '나를 쓰러뜨린 사람이 내 손패 수만큼(최대 3장) 손패를 버립니다.' },
  { id: 'lubu',       name: '여포',   glyph: '布', faction: '군', hp: 5, skill: '광전', desc: '체력 5. 대신 막기를 쓸 수 없습니다.', last: '적토', lastDesc: '내 장비를 모두 나를 쓰러뜨린 사람의 손패로 넘깁니다.' },
  { id: 'diaochan',   name: '초선',   glyph: '蟬', faction: '군', hp: 3, skill: '경국', desc: '나를 노린 베기는 30% 확률로 빗나갑니다.', last: '연환', lastDesc: '나를 쓰러뜨린 사람이 다음 사람과 일기토를 벌입니다.' },
  { id: 'huatuo',     name: '화타',   glyph: '佗', faction: '군', hp: 3, skill: '의술', desc: '약초를 쓰면 체력을 2 회복합니다.', last: '청낭', lastDesc: '살아 있는 모두가 체력 1 회복합니다.' },
];

const ROLES = {
  lord:    { name: '군주',   goal: '모든 반군과 야심가를 물리치세요. 정체가 공개되며 체력이 1 더 많습니다.' },
  guard:   { name: '호위장', goal: '군주를 지키며 모든 반군과 야심가를 물리치세요. 군주는 누가 호위장인지 모릅니다.' },
  rebel:   { name: '반군',   goal: '군주를 쓰러뜨리세요. 다른 반군이 누구인지는 모릅니다.' },
  schemer: { name: '야심가', goal: '최후의 1인이 되세요. 다른 이들을 먼저 정리하고 군주는 마지막에 쓰러뜨려야 합니다.' },
};

const ROLE_SETS = {
  4: ['lord', 'rebel', 'rebel', 'schemer'],
  5: ['lord', 'guard', 'rebel', 'rebel', 'schemer'],
  6: ['lord', 'guard', 'rebel', 'rebel', 'rebel', 'schemer'],
  7: ['lord', 'guard', 'guard', 'rebel', 'rebel', 'rebel', 'schemer'],
};

const TEAM = { lord: 'lord', guard: 'lord', rebel: 'rebel', schemer: 'schemer' };
const FACTION_CLASS = { 위: 'wei', 촉: 'shu', 오: 'wu', 군: 'qun' };

class GameOver extends Error {
  constructor(winner) { super('game over'); this.winner = winner; }
}
class Aborted extends Error {}

/* ───────── 기본 동작 ───────── */

function buildDeck() {
  const d = [];
  for (const [k, n] of Object.entries(DECK_LIST)) for (let i = 0; i < n; i++) d.push({ id: ++uid, k });
  return shuffle(d);
}

function drawCard() {
  if (!G.deck.length) {
    if (!G.discard.length) return null;
    const n = G.discard.length;
    G.deck = shuffle(G.discard);
    G.discard = [];
    log('버린 카드를 섞어 덱을 다시 만들었습니다.', 'sys');
    emit('reshuffle', { n });
  }
  return G.deck.pop();
}
function draw(p, n) {
  for (let i = 0; i < n; i++) {
    const c = drawCard();
    if (c) p.hand.push(c);
  }
}

// 기록에는 이름 대신 표식을 넣어 두고, 보는 기기에서 '(나)'를 붙여 풀어 쓴다
const nm = (p) => `⟦${p.id}⟧`; // 숫자(피해·체력)와 섞이지 않게 표식으로 감싼다
const dispName = (p) => (p.isHuman ? `${p.hero.name}(나)` : p.hero.name);
const fmt = (s) => String(s).replace(/⟦(\d+)⟧/g, (_, id) => (G && G.players[+id] ? dispName(G.players[+id]) : '?'));
const alivePlayers = () => G.players.filter((p) => p.alive);
const lordOf = () => G.players.find((p) => p.role === 'lord');
const hasAnyCard = (p) => p.hand.length > 0 || Object.values(p.equip).some(Boolean);

/** priv: { ids: [이 문장을 볼 수 있는 사람], alt: 나머지가 볼 문장 } */
function log(text, cls = '', priv = null) {
  const e = { text, cls };
  if (priv) Object.assign(e, priv);
  G.log.push(e);
  if (G.log.length > 300) G.log.shift();
}
const logFor = (e, id) => (e.ids && !e.ids.includes(id) ? e.alt : e.text);
const CARD_BY_NAME = () => Object.fromEntries(Object.entries(CARDS).map(([k, d]) => [d.name, k]));
/** 기록 글에서 「카드」 와 (카드) 를 눌러 볼 수 있게 감싼다 */
function linkCards(html) {
  const by = CARD_BY_NAME();
  return html
    .replace(/「([^」]+)」/g, (m, n) => (by[n] ? `<span class="lk" data-card="${by[n]}">「${n}」</span>` : m))
    .replace(/\(([^()]+)\)/g, (m, n) => (by[n] ? `(<span class="lk" data-card="${by[n]}">${n}</span>)` : m));
}
/** chat: 대화 줄이면 말한 사람 이름을 그 사람의 이름 색으로 칠한다 */
const fmtLinked = (s, chat = false) => linkCards(esc(String(s))).replace(/⟦(\d+)⟧/g, (m, id) => {
  const p = G && G.players[+id];
  if (!p) return '?';
  const c = chat ? nickColor(p, p.isHuman) : '';
  return `<span class="lk who${c ? ' nc' : ''}" data-hero="${p.id}"${c ? ` style="color:${c}"` : ''}>${esc(dispName(p))}</span>`;
});
function renderLogBar() { if (G) $('#logBar').innerHTML = G.log.slice(-14).map(logLine).join(''); }
const logLine = (e) => `<div class="ll ${e.cls}">${fmtLinked(e.ids ? logFor(e, meP().id) : e.text, e.cls === 'chat')}</div>`;

/* ───────── 소리·이펙트 연결 (모듈이 없으면 아무것도 하지 않음) ───────── */

function sfx(name, ...a) {
  const S = globalThis.SFX;
  if (S) S.play(name, ...a);
}

const FX_SOUND = {
  equip: 'equip', slash: 'slash', block: 'block', miss: 'miss', damage: 'hit', heal: 'heal',
  fireball: 'fire', burnHit: 'fire', lunge: 'card', clang: 'clash', arrow: 'arrow', clash: 'clash', steal: 'steal', shatter: 'shatter',
  drawCards: 'draw', death: 'death', turn: 'turn',
};
function fx(name, ...args) {
  if (FX_SOUND[name]) sfx(FX_SOUND[name], name === 'damage' ? args[1] : undefined);
  const F = globalThis.FX;
  if (!F || !F[name]) return undefined;
  try { return F[name](...args); } catch (e) { console.warn(e); return undefined; }
}

/* ───────── 전장 배경 ─────────
 * 판마다 전장 하나를 골라 화면 뒤에 깐다 (Animagine XL 4.0 으로 만든 그림 — 출처는 CREDITS.md) */
const FIELDS = [
  { id: 'chibi', name: '적벽' },
  { id: 'changban', name: '장판교' },
  { id: 'guandu', name: '관도' },
  { id: 'wuzhang', name: '오장원' },
  { id: 'luoyang', name: '낙양' },
];
function applyField(id) {
  if (!IN_BROWSER) return;
  const f = FIELDS.find((x) => x.id === id);
  document.body.classList.toggle('has-field', !!f);
  document.body.style.setProperty('--field', f ? `url("bg/${f.id}.jpg")` : 'none');
  // 곡은 하나(bgm). 대기 화면에서는 조금 크게, 게임이 시작되면 잔잔하게
  if (globalThis.SFX && globalThis.SFX.setMusicLevel) globalThis.SFX.setMusicLevel(f ? 'game' : 'lobby');
}

/* ───────── 초상과 표정 ─────────
 * 장수마다 기본·공격·피격·기쁨·쓰러짐 다섯 장. 표정 그림이 없으면 기본 그림, 그것도 없으면 글자로 대신한다. */
const EMOS = ['normal', 'angry', 'hurt', 'smile', 'down'];
const MOOD = new Map(); // 사람 id → { emo, until }
function moodOf(p) {
  if (!p) return 'normal';
  if (!p.alive) return 'down';
  const m = MOOD.get(p.id);
  return m && m.until > Date.now() ? m.emo : 'normal';
}
const porSrc = (hero, emo) => `portraits/${hero.id}${emo && emo !== 'normal' ? `_${emo}` : ''}.jpg`;
function portraitHTML(hero, p) {
  // Animagine XL 4.0 으로 만든 그림 — 출처는 CREDITS.md
  const emo = moodOf(p);
  const tag = p ? ` data-por="${p.id}"` : '';
  return `<img src="${porSrc(hero, emo)}" alt="${hero.name}"${tag} draggable="false" onerror="porFail(this,'${hero.id}','${hero.glyph}')">`;
}
globalThis.porFail = (img, id, glyph) => {
  if (!img.dataset.f && !/portraits\/[a-z]+\.jpg$/.test(img.src)) { img.dataset.f = 1; img.src = `portraits/${id}.jpg`; return; }
  img.replaceWith(Object.assign(document.createElement('span'), { className: 'glyph', textContent: glyph }));
};
/** 표정을 잠깐 바꾼다. 온라인이면 모두의 화면에서 같이 바뀐다 */
function mood(p, emo, ms = 1600) {
  if (p && p.alive) emit('mood', { id: p.id, emo, ms });
}
function setMoodLocal(id, emo, ms) {
  const p = G.players[id];
  if (!p || !IN_BROWSER) return;
  const until = Date.now() + ms;
  MOOD.set(id, { emo, until });
  const apply = () => {
    const e = moodOf(p);
    for (const img of document.querySelectorAll(`img[data-por="${id}"]`)) swapSrc(img, porSrc(p.hero, e));
  };
  apply();
  setTimeout(() => { const m = MOOD.get(id); if (m && m.until === until) { MOOD.delete(id); apply(); } }, ms + 30);
}
/** 이번 판에 나오는 장수들의 표정 그림을 미리 받아 둔다 (처음 바뀔 때 깜빡이지 않도록) */
function preloadMoods(players) {
  if (!IN_BROWSER) return;
  for (const p of players) for (const e of EMOS) warmImg(porSrc(p.hero, e));
}
// 받아서 풀어 둔 그림을 붙잡아 둔다 (휴대폰이 메모리에서 버리지 않게)
const WARM = new Map();
function warmImg(src) {
  let i = WARM.get(src);
  if (!i) {
    i = new Image();
    i.src = src;
    if (i.decode) i.decode().catch(() => {});
    WARM.set(src, i);
  }
  return i;
}
/** 그림을 바꿀 때 새 그림이 다 준비된 뒤에 바꾼다 (그 사이 빈 칸으로 진영색 바탕이 비치지 않게) */
function swapSrc(img, src) {
  if (img.getAttribute('src') === src) return;
  img.dataset.want = src;
  const w = warmImg(src);
  const done = () => { if (img.dataset.want === src) { delete img.dataset.f; img.src = src; } };
  if (w.complete && w.naturalWidth) done();
  else if (w.decode) w.decode().then(done, done);
  else { w.addEventListener('load', done, { once: true }); w.addEventListener('error', done, { once: true }); }
}

// 자리(좌석) 요소
function seatBase(p) {
  return document.querySelector(`.seat[data-pid="${p.id}"]`);
}
// 중앙 무대에 올라 있으면 그쪽 초상을 돌려줘 이펙트가 화면 중앙에 크게 보이게 함
function seatEl(p) {
  if (G && G.spot && G.spot.includes(p.id)) {
    const s = document.querySelector(`#spot [data-spid="${p.id}"] .sp-por`);
    if (s) return s;
  }
  return seatBase(p);
}

/* ───────── 연출 이벤트 ─────────
 * 게임을 돌리는 쪽이 emit 하면 이 기기에서 바로 재생하고, 온라인이면 참가자들에게도 보내
 * 각자 자기 화면 기준(내 자리·내 손패)으로 재생한다. 사람·카드는 화면 요소 대신 표식으로 넘긴다. */

const P = (p) => ({ $p: p.id });          // → 그 사람의 자리 요소
const MINE = (p) => ({ $mine: p.id });    // → 그 사람이 이 기기의 나인가
const DEF = (k) => ({ $def: k });         // → 카드 정의
function resolveArg(a) {
  if (a && typeof a === 'object') {
    if ('$p' in a) return seatEl(G.players[a.$p]);
    if ('$mine' in a) return meP().id === a.$mine;
    if ('$def' in a) return CARDS[a.$def];
  }
  return a;
}

function emit(type, data = {}) {
  if (isHostOnline()) {
    flushState();
    globalThis.NET.broadcast({ t: 'ev', type, data });
  }
  return playEvent(type, data);
}
const fxE = (name, ...args) => emit('fx', { n: name, a: args });

function playEvent(type, data) {
  if (!G) return undefined;
  const h = EVENTS[type];
  try { return h ? h(data) : undefined; } catch (e) { console.warn(e); return undefined; }
}

// 손에서 사라진 카드가 있던 자리 (연출 시작 위치로 씀)
const lastRects = new Map();
function cardRect(p, c, from) {
  if (!IN_BROWSER) return null;
  if (p.isHuman && from === 'hand') return handCardRect(c) || lastRects.get(c.id) || seatBase(p);
  return seatEl(p);
}

const EVENTS = {
  fx: ({ n, a }) => fx(n, ...a.map(resolveArg)),
  sfx: ({ n }) => sfx(n),
  toast: ({ text, to }) => { if (to === undefined || to === meP().id) toast(text); },
  peek({ id, i }) { PEEK = { id, i }; applyPeek(); },
  turnStart({ id, n }) {
    PEEK = { id: null, i: -1 };
    const p = G.players[id];
    sfx('draw');
    if (p.isHuman) fx('turn', '나의 차례', `카드 ${n}장을 뽑았습니다`);
    else fx('dealTo', seatBase(p), n);
  },
  /** 카드를 뽑음: 덱에서 카드가 날아간다 (나는 손패로, 남은 자리로) */
  drawn({ id, n }) {
    const p = G.players[id];
    sfx('draw');
    fx('dealTo', p.isHuman ? $('#hand') : seatBase(p), n);
    fx('drawCards', seatBase(p), n);
  },
  banner({ text, sub }) { sfx('turn'); fx('turn', text, sub); },
  spot({ id, k, tid, label }) { spotOpenLocal(G.players[id], k, tid == null ? null : G.players[tid], label); },
  spotClose() { spotCloseLocal(); },
  /** 버린 카드: 가운데 버린 더미로 날아가 쌓인다 (남이 버린 카드도 앞면이 보인다) */
  burn({ id, cards }) {
    const F = IN_BROWSER && globalThis.FX;
    const p = G.players[id];
    const pile = IN_BROWSER && $('#discPile');
    if (!F || !cards.length || !pile) return undefined;
    sfx('discard');
    return Promise.all(cards.map((c, i) => F.flyCard({
      from: cardRect(p, c, 'hand'), to: pile, face: true, html: cardFace(c.k), cls: cardCls(c.k),
      s0: p.isHuman ? 1 : 0.45, s1: 0.6, arc: 40, r0: (i - cards.length / 2) * 6, r1: -6 + ((i * 7) % 12), dur: 520 + i * 80,
    })));
  },
  /** 덱이 떨어지면 버린 카드를 모아 섞어 덱으로 */
  reshuffle({ n }) {
    const F = IN_BROWSER && globalThis.FX;
    if (F && F.reshuffle) F.reshuffle($('#discPile'), $('#deckPile'), n);
    if (IN_BROWSER) toast('버린 카드를 섞어 덱을 다시 채웁니다');
  },
  /** 교란: 떼어 낸 카드가 드러난 뒤 금이 가며 산산조각 */
  shatter({ id, c, from }) {
    const F = IN_BROWSER && globalThis.FX;
    const t = G.players[id];
    if (!F) { fx('shatter', null); return undefined; }
    sfx('card');
    setTimeout(() => sfx('shatter'), 700 * Math.min(1, pace() + 0.3));
    const tint = { basic: '#8e2a1c', tactic: '#2d4a73', equip: '#8a6420' }[CARDS[c.k].type];
    return F.shatterCard({ html: cardFace(c.k), cls: cardCls(c.k), from: cardRect(t, c, from) }, { to: seatEl(t), tint });
  },
  /** 탈취: 카드가 대상에게서 가져간 사람에게 날아감. 내가 볼 수 있는 카드만 앞면으로 보인다 */
  steal({ id, tid, c, from }) {
    const F = IN_BROWSER && globalThis.FX;
    if (!F) return undefined;
    const p = G.players[id];
    const target = G.players[tid];
    const publicCard = from !== 'hand';
    const startFace = publicCard || target.isHuman;
    const endFace = publicCard || p.isHuman;
    sfx('steal');
    return F.flyCard({
      from: cardRect(target, c, from), to: p.isHuman ? $('#hand') : seatEl(p),
      html: cardFace(c.k), cls: cardCls(c.k),
      face: startFace, flip: startFace !== endFace,
      s0: target.isHuman && from === 'hand' ? 1 : 0.6, s1: p.isHuman ? 1 : 0.5,
      r0: -10, r1: 8, arc: 70, dur: 760, hold: p.isHuman ? 120 : 0,
    });
  },
  chat({ id, text }) {
    const who = G.players[id];
    G.chat.push({ id, text });
    if (G.chat.length > 120) G.chat.shift();
    if (!chatIsOpen()) G.unread++;
    renderChat();
    fx('bubble', seatBase(who), esc(text), who === meP());
    renderLogBar();
    sfx('chat');
  },
  mood({ id, emo, ms }) { setMoodLocal(id, emo, ms); },
  pickOpen(d) { pickOpenLocal(d); },
  pickHover({ i }) { pickHoverLocal(i); },
  pickChoose({ i }) { pickChooseLocal(i); },
  pickClose() { pickCloseLocal(); },
  over({ winner }) { showGameOver(winner); },
};

/* ───────── 카드 이동 연출 (버리기·탈취·파괴) ───────── */

/** 연출을 기다리되, 화면이 백그라운드라 애니메이션이 멈춰도 게임은 계속되게 한다 */
async function cardFx(promise, maxMs) {
  if (!promise) return;
  const t = gameToken;
  await Promise.race([Promise.resolve(promise).catch(() => {}), new Promise((r) => setTimeout(r, maxMs * pace()))]);
  if (t !== gameToken) throw new Aborted();
}

const burnFx = (p, cards) => cardFx(emit('burn', { id: p.id, cards: cards.map((c) => ({ id: c.id, k: c.k })) }), 2600);
const shatterFx = (target, x) => cardFx(emit('shatter', { id: target.id, c: { id: x.c.id, k: x.c.k }, from: x.from }), 1800);
async function stealFx(p, target, x) {
  await cardFx(emit('steal', { id: p.id, tid: target.id, c: { id: x.c.id, k: x.c.k }, from: x.from }), 1600);
  p.hand.push(x.c);
  render();
}

/* ───────── 중앙 무대 (카드 사용 연출) ───────── */

function spotSide(q) {
  return `<div class="sp-side ${FACTION_CLASS[q.hero.faction]}" data-spid="${q.id}">
    <div class="sp-por">${portraitHTML(q.hero, q)}</div>
    <div class="sp-name">${dispName(q)}</div>
    <div class="hp sp-hp">${hearts(q)}</div>
  </div>`;
}

const spotOpen = (p, card, target, label) => emit('spot', { id: p.id, k: card.k, tid: target ? target.id : null, label: label || null });
function spotClose() {
  if (!G || !G.spot) return;
  emit('spotClose');
}

function spotOpenLocal(p, k, target, label) {
  const d = CARDS[k];
  G.spotK = k;
  G.spot = [p.id].concat(target ? [target.id] : []);
  if (!IN_BROWSER) return;
  const el = $('#spot');
  el.innerHTML = `
    <div class="sp-row">
      ${spotSide(p)}
      <div class="sp-mid">
        <div class="sp-card card t-${d.type}">${cardFace(k)}</div>
        ${target ? '<div class="sp-arrow">▶</div>' : ''}
      </div>
      ${target ? spotSide(target) : ''}
    </div>
    <div class="sp-desc">${label || d.desc}</div>`;
  el.className = `show ${target ? 'duo' : 'solo'}`;
  sfx('card');
}

function spotCloseLocal() {
  if (!G || !G.spot) return;
  G.spot = null;
  const k = G.spotK;
  G.spotK = null;
  if (IN_BROWSER) {
    const c = $('#spot .sp-card');
    const pile = $('#discPile');
    const F = globalThis.FX;
    if (k && CARDS[k].type !== 'equip' && c && pile && F && F.flyCard && $('#spot').classList.contains('show')) {
      F.flyCard({ from: c.getBoundingClientRect(), to: pile, face: true, html: cardFace(k), cls: cardCls(k), s0: 1, s1: 0.6, arc: 30, r1: -4, dur: 480 });
    }
    $('#spot').className = 'hide';
  }
}

/* ───────── 거리·사거리 ───────── */

function dist(a, b) {
  const alive = alivePlayers();
  const n = alive.length;
  const i = alive.indexOf(a);
  const j = alive.indexOf(b);
  if (i < 0 || j < 0) return 99;
  let d = Math.abs(i - j);
  d = Math.min(d, n - d);
  if (b.equip.horse) d += 1;
  if (a.equip.scout) d -= 1;
  return Math.max(1, d);
}
function range(p) {
  let r = p.equip.weapon ? CARDS[p.equip.weapon.k].range : 1;
  if (p.hero.id === 'huangzhong') r += 1;
  return r;
}
const inRange = (a, b) => dist(a, b) <= range(a);
/** 결전: 이 라운드부터 모두 베기 +1 (판이 늘어지지 않게) */
const SHOWDOWN_ROUND = 6;
const inShowdown = () => !!G && G.round >= SHOWDOWN_ROUND;
const slashLimit = (p) => (p.equip.weapon && p.equip.weapon.k === 'crossbow' ? 99 : 1 + p.extraSlash + (inShowdown() ? 1 : 0));
const handLimit = (p) => Math.max(0, p.hp) + (p.hero.id === 'sunquan' ? 2 : 0);

function othersInOrder(p) {
  const n = G.players.length;
  const i = G.players.indexOf(p);
  const res = [];
  for (let k = 1; k < n; k++) {
    const q = G.players[(i + k) % n];
    if (q.alive) res.push(q);
  }
  return res;
}

/** 대상이 필요한 카드면 가능한 대상 배열, 아니면 null */
function targetsFor(p, card) {
  const others = alivePlayers().filter((q) => q !== p);
  switch (card.k) {
    case 'slash':
      return p.slashUsed < slashLimit(p) ? others.filter((q) => inRange(p, q)) : [];
    case 'duel':
      return others;
    case 'steal':
      return others.filter((q) => q.hero.id !== 'simayi' && dist(p, q) <= 1 && hasAnyCard(q));
    case 'sabotage':
      return others.filter((q) => q.hero.id !== 'simayi' && hasAnyCard(q));
    default:
      return null;
  }
}

function whyNot(p, card) {
  if (card.k === 'dodge') return '막기는 공격을 받을 때만 씁니다.';
  if (card.k === 'herb' && p.hp >= p.maxHp) return '체력이 가득 차 있습니다.';
  if (card.k === 'kurou' && p.hp <= 1) return '체력이 1이면 쓸 수 없습니다.';
  if (card.k === 'tuntian' && p.equip.farm) return '이미 둔전을 깔아 두었습니다.';
  if (card.k === 'slash' && p.slashUsed >= slashLimit(p)) return '이번 턴에는 베기를 더 쓸 수 없습니다.';
  const t = targetsFor(p, card);
  if (t && !t.length) {
    if (card.k === 'slash') return '사거리 안에 대상이 없습니다.';
    if (card.k === 'steal') return '거리 1 이내에 빼앗을 대상이 없습니다.';
    return '고를 수 있는 대상이 없습니다.';
  }
  return null;
}
const canPlay = (p, card) => whyNot(p, card) === null;

/** 손패·장비 중 무작위 1장을 떼어 낸다. { c, from: 'hand' | 장비칸 } */
function takeRandom(t) {
  const pool = t.hand.map((c) => ({ c, from: 'hand' }));
  for (const [slot, c] of Object.entries(t.equip)) if (c) pool.push({ c, from: slot });
  if (!pool.length) return null;
  const x = pool[rand(pool.length)];
  if (x.from === 'hand') t.hand.splice(t.hand.indexOf(x.c), 1);
  else t.equip[x.from] = null;
  return x;
}

/* ───────── 카드 고르기 (탈취·교란) ─────────
 * 대상의 손패(뒷면)와 장비(앞면)를 화면 가운데 쫙 펼친다. 고르는 사람이 손을 올린 카드는
 * 모두의 화면에서 들려 보이고, 대상 본인은 자기 카드 앞면을 보며 어느 것을 노리는지 지켜본다. */
/** 명광개를 끼고 있으면 최대 체력 +1. 벗겨지면 되돌린다 */
function syncMingguang(p) {
  const on = !!(p.equip.armor && p.equip.armor.k === 'mingguang');
  if (on === !!p.mg) return;
  p.mg = on;
  if (on) { p.maxHp += 1; if (p.alive) p.hp += 1; }
  else { p.maxHp -= 1; p.hp = Math.min(p.hp, p.maxHp); }
}
function syncAllMingguang() {
  if (!G || !G.players || (globalThis.NET && globalThis.NET.role === 'guest')) return;
  for (const p of G.players) if (p.equip) syncMingguang(p);
}
/** 차례인 사람이 만지작거리는 카드 (자리 밑에 펼친 뒷면 중 몇 번째를 들어 올릴지) */
let PEEK = { id: null, i: -1 };
const FAN_MAX = 8;
function fanHTML(p) {
  const n = Math.min(p.hand.length, FAN_MAX);
  if (!n) return '';
  return `<div class="tfan" data-fan="${p.id}">${Array.from({ length: n }, (_, k) => `<i style="--k:${(k - (n - 1) / 2).toFixed(1)}"></i>`).join('')}</div>`;
}
function applyPeek() {
  if (!IN_BROWSER) return;
  for (const fan of document.querySelectorAll('.tfan')) {
    const on = +fan.dataset.fan === PEEK.id ? Math.min(PEEK.i, fan.children.length - 1) : -1;
    [...fan.children].forEach((c, k) => c.classList.toggle('up', k === on));
  }
}
let PICK = null;          // 이 기기에 펼쳐진 고르기 { id, tid, n, mine, resolve, timer }
let pickHostPeer = null;  // 방장: 지금 고르는 참가자의 연결 (손 올림 중계용)

function pickPool(t) {
  const pool = t.hand.map((c, hi) => ({ c, from: 'hand', hi }));
  for (const [slot, c] of Object.entries(t.equip)) if (c) pool.push({ c, from: slot });
  return pool;
}

/** 방장: p 가 t 의 카드 1장을 골라 떼어 낸다. { c, from } */
async function choosePick(p, t, verb) {
  const pool = pickPool(t);
  if (!pool.length) return null;
  const items = pool.map((x) => (x.from === 'hand' ? { from: 'hand', hi: x.hi } : { from: x.from, k: x.c.k }));
  emit('pickOpen', { id: p.id, tid: t.id, verb, items });
  await sleep(550);
  const n = items.length;
  const sec = promptSec(12);
  let i;
  if (p.ctrl === 'local') {
    i = await localPick(sec);
  } else if (p.ctrl === 'remote') {
    pickHostPeer = p.peer;
    const v = await askRemote(p, 'pick', { n, sec }, sec);
    pickHostPeer = null;
    i = Number.isInteger(v) && v >= 0 && v < n ? v : rand(n);
  } else {
    // AI: 이것저것 손을 올려 보다가 하나를 고른다 (장비가 있으면 조금 더 노린다)
    const equipIdx = items.map((x, k) => (x.from !== 'hand' ? k : -1)).filter((k) => k >= 0);
    i = equipIdx.length && Math.random() < 0.45 ? equipIdx[rand(equipIdx.length)] : rand(n);
    const looks = Math.min(n, 2 + rand(3));
    for (let k = 0; k < looks; k++) {
      emit('pickHover', { i: k === looks - 1 ? i : rand(n) });
      await sleep(380 + rand(300));
    }
  }
  emit('pickChoose', { i });
  await sleep(700);
  emit('pickClose');
  const x = pool[i];
  if (x.from === 'hand') t.hand.splice(t.hand.indexOf(x.c), 1);
  else t.equip[x.from] = null;
  return { c: x.c, from: x.from };
}

/** 이 기기의 사람이 고른다 (방장 쪽 사람). 시간이 지나면 무작위 */
function localPick(sec) {
  return new Promise((res) => {
    if (!PICK) { res(0); return; }
    const n = PICK.n;
    const done = (i) => {
      if (!PICK || PICK.resolve !== done) return;
      clearTimeout(PICK.timer);
      PICK.resolve = null;
      res(i);
    };
    PICK.resolve = done;
    if (sec) PICK.timer = setTimeout(() => done(rand(n)), sec * 1000);
    pickHint('가져갈 카드를 고르세요');
  });
}

function pickHint(text) {
  const h = IN_BROWSER && document.querySelector('#pick .pk-sub');
  if (h) h.textContent = text;
}

/** 내가 손을 올린 카드를 모두에게 알린다 */
function pickHoverMine(i) {
  if (!PICK || !PICK.mine || PICK.last === i) return;
  PICK.last = i;
  if (isGuest()) { pickHoverLocal(i); globalThis.NET.toHost({ t: 'pickHover', i }); } else emit('pickHover', { i });
}

function pickOpenLocal({ id, tid, verb, items }) {
  pickCloseLocal();
  const p = G.players[id];
  const t = G.players[tid];
  const me = meP();
  PICK = { id, tid, n: items.length, mine: p === me && p.ctrl !== 'ai', resolve: null, timer: 0, last: -1 };
  if (!IN_BROWSER) return;
  const cards = items.map((x, i) => {
    const k = x.from === 'hand' ? (t === me && me.hand[x.hi] ? me.hand[x.hi].k : null) : x.k;
    const tag = x.from === 'hand' ? '' : '<span class="pk-tag">장비</span>';
    const rot = ((i - (items.length - 1) / 2) * 3).toFixed(1);
    return k
      ? `<div class="pk ${cardCls(k)}" data-i="${i}" style="--r:${rot}deg">${cardFace(k)}${tag}</div>`
      : `<div class="pk cback" data-i="${i}" style="--r:${rot}deg"><div class="cb-seal">覇</div></div>`;
  }).join('');
  const sub = PICK.mine ? '가져갈 카드를 고르세요' : t === me ? '내 카드 중 무엇을 노릴까…' : '';
  const el = document.createElement('div');
  el.id = 'pick';
  if (!PICK.mine) el.className = 'watch'; // 구경하는 사람은 막지 않는다: 버린 카드·장수 정보·메뉴를 그대로 볼 수 있게
  // 누가 누구 것을 노리는지는 탁자 위 화살표(커진 두 자리)로 보여 준다
  el.innerHTML = `<div class="pk-sub">${sub}</div><div class="pk-row${PICK.mine ? ' mine' : ''}">${cards}</div>`;
  document.body.appendChild(el);
  sfx('card');
  requestAnimationFrame(() => el.classList.add('show'));
  render();
  if (PICK.mine) {
    const row = el.querySelector('.pk-row');
    const at = (e) => e.target.closest('[data-i]');
    row.addEventListener('pointerover', (e) => { const c = at(e); if (c) pickHoverMine(+c.dataset.i); });
    row.addEventListener('pointerdown', (e) => { const c = at(e); if (c) pickHoverMine(+c.dataset.i); });
    row.addEventListener('click', (e) => {
      const c = at(e);
      if (c && PICK && PICK.resolve) { pickHoverMine(+c.dataset.i); PICK.resolve(+c.dataset.i); }
    });
  }
}
function pickHoverLocal(i) {
  if (!IN_BROWSER) return;
  const row = document.querySelector('#pick .pk-row');
  if (!row) return;
  for (const c of row.children) c.classList.toggle('hov', +c.dataset.i === i);
  sfx('click');
}
function pickChooseLocal(i) {
  if (PICK) { clearTimeout(PICK.timer); PICK.resolve = null; }
  if (!IN_BROWSER) return;
  const row = document.querySelector('#pick .pk-row');
  if (!row) return;
  for (const c of row.children) {
    c.classList.toggle('chosen', +c.dataset.i === i);
    c.classList.toggle('gone', +c.dataset.i !== i);
  }
  pickHint('');
  sfx('select');
}
function pickCloseLocal() {
  if (PICK) clearTimeout(PICK.timer);
  PICK = null;
  if (!IN_BROWSER) return;
  const el = document.getElementById('pick');
  if (!el) return;
  el.classList.remove('show');
  setTimeout(() => el.remove(), 250);
  if (G) render();
}

/* ───────── 의심도 (AI가 정체를 추리) ───────── */

function noteAggression(p, t) {
  if (p.role === 'lord') return; // 군주는 정체가 공개되어 있음
  const st = G.sus[t.id] || 0;
  if (t.role === 'lord') G.sus[p.id] += 3;
  else if (st > 1) G.sus[p.id] -= 1.5;
  else if (st < -1) G.sus[p.id] += 1.5;
}

function hostility(p, q) {
  const s = G.sus[q.id] || 0;
  // 정보가 없어 모두 가만히 있으면 판이 끝나지 않으므로, 라운드가 지날수록 '수상하지 않은 사람'도 조금씩 의심한다
  const restless = Math.min(0.6, Math.max(0, (G.round - 2) * 0.1));
  switch (p.role) {
    case 'lord':
    case 'guard':
      if (q.role === 'lord') return -10;
      return s > -1 ? Math.max(s, s + restless) : s;
    case 'rebel':
      if (q.role === 'lord') return 10;
      return s < 1 ? Math.max(-s, -s + restless * 0.5) : -s;
    case 'schemer': {
      const rest = alivePlayers().filter((x) => x !== p && x.role !== 'lord');
      if (!rest.length) return q.role === 'lord' ? 10 : 0;
      if (q.role === 'lord') return q.hp <= 2 ? -5 : -1;
      return Math.max(s, 0.5); // 군주 외에는 모두 결국 정리할 대상
    }
  }
  return 0;
}

/* ───────── 대화 ───────── */

let lastSay = 0;

function chatPush(who, text) {
  if (!G) return;
  log(`💬 ⟦${who.id}⟧: ${String(text).replace(/[⟦⟧]/g, '')}`, 'chat'); // 전투 기록에도 남긴다
  emit('chat', { id: who.id, text });
}

/** AI 장수의 상황별 대사 */
function say(p, cat, prob = 1) {
  const L = globalThis.LINES;
  if (!L || p.ctrl !== 'ai' || isGuest() || Math.random() > prob) return;
  const now = Date.now();
  if (cat !== 'die' && now - lastSay < 1500) return;
  const own = (L.hero[p.hero.id] && L.hero[p.hero.id][cat]) || [];
  const gen = L.generic[cat] || [];
  const pool = own.length && Math.random() < 0.7 ? own : own.concat(gen);
  if (!pool.length) return;
  lastSay = now;
  chatPush(p, pool[rand(pool.length)]);
}

function replyLine(p, text) {
  const L = globalThis.LINES;
  const side = p.role === 'rebel' || (p.role === 'schemer' && Math.random() < 0.5) ? 'rebel' : 'loyal';
  for (const k of L.keyword) {
    if (k.words.some((w) => text.includes(w))) return k[side][rand(k[side].length)];
  }
  return L.generic.reply[rand(L.generic.reply.length)];
}

function playerSay(raw, who) {
  if (!G || !globalThis.LINES) return;
  const text = String(raw).trim().slice(0, 60);
  if (!text) return;
  if (isGuest()) { globalThis.NET.toHost({ t: 'chat', text }); return; }
  chatPush(who || meP(), text);
  const token = gameToken;
  const ais = shuffle(alivePlayers().filter((p) => p.ctrl === 'ai'));
  const n = ais.length > 1 && Math.random() < 0.35 ? 2 : 1;
  ais.slice(0, n).forEach((p, i) => {
    setTimeout(() => {
      if (token !== gameToken || !G || !p.alive) return;
      chatPush(p, replyLine(p, text));
    }, 900 + i * 1300 + rand(700));
  });
}

/* ───────── 타이머 (줄 타는 심지) ───────── */

const ROPE_MS = 15000;
const TIMER = { turn: null, prompt: null, paused: 0, last: Date.now(), ropeShown: false, lastSec: null, fuseAt: 0 };

function timerStart(slot, sec, onExpire) {
  if (!sec) return;
  TIMER[slot] = { end: Date.now() + sec * 1000, total: sec * 1000, onExpire };
  TIMER.lastSec = null;
}
function timerStop(slot) {
  TIMER[slot] = null;
  if (slot === 'turn') hideRope();
}
function timerReset() {
  TIMER.hold = false;
  TIMER.turn = null;
  TIMER.prompt = null;
  TIMER.paused = 0;
  hideRope();
}
// 온라인에서는 다른 사람을 기다리게 하므로 메뉴를 열어도 시간이 멈추지 않는다
function timerPause() { if (!TIMER.paused && !NETW()?.role) TIMER.paused = Date.now(); }
function timerResume() { TIMER.paused = 0; }

/** 남은 시간 막대. 창을 다시 그려도 가득 찼다가 줄어드는 일이 없게 지금 남은 만큼으로 그린다 */
function ptimerHTML() {
  const P = TIMER.prompt;
  const rem = P ? Math.max(0, P.end - Date.now()) : 1;
  const k = P ? Math.max(0, Math.min(1, rem / P.total)) : 1;
  return `<div class="ptimer"><i class="${P && rem < 4000 ? 'low' : ''}" style="width:${(k * 100).toFixed(1)}%"></i></div>`;
}

function timerTick() {
  const now = Date.now();
  const dt = now - TIMER.last;
  TIMER.last = now;
  const P = TIMER.prompt;
  const T = TIMER.turn;
  if (TIMER.paused) {
    if (P) P.end += dt;
    if (T) T.end += dt;
    return;
  }
  // 카드 효과가 진행되는 동안(전체 공격, 카드 빼앗기 등) 턴 시간은 멈춘다
  if (T && TIMER.hold) { T.end += dt; return; }
  if (P) {
    if (T) T.end += dt; // 응답을 고르는 동안 내 턴 시간은 멈춤
    const rem = P.end - now;
    const bar = document.querySelector('#modalSheet .ptimer i');
    if (bar) {
      bar.style.width = `${Math.max(0, (rem / P.total) * 100)}%`;
      bar.classList.toggle('low', rem < 4000);
    }
    tickSound(rem, 4);
    if (rem <= 0) {
      TIMER.prompt = null;
      P.onExpire();
    }
    return;
  }
  if (T) {
    const rem = T.end - now;
    updateRope(rem);
    tickSound(rem, 5);
    if (rem <= 0) {
      TIMER.turn = null;
      hideRope();
      T.onExpire();
    }
  }
}

function tickSound(rem, lastN) {
  const sec = Math.ceil(rem / 1000);
  if (sec <= lastN && sec > 0 && sec !== TIMER.lastSec) {
    TIMER.lastSec = sec;
    sfx('tick');
  }
}

function updateRope(rem) {
  const rope = $('#rope');
  const endBtn = $('#endBtn');
  if (rem > ROPE_MS) {
    hideRope();
    return;
  }
  if (!TIMER.ropeShown) {
    TIMER.ropeShown = true;
    rope.hidden = false;
    // 상대가 재촉함
    const ais = G ? alivePlayers().filter((p) => p.ctrl === 'ai') : [];
    if (ais.length) say(ais[rand(ais.length)], 'hurry', 1);
  }
  const k = Math.max(0, rem / ROPE_MS);
  rope.querySelector('.fuse').style.width = `${k * 100}%`;
  rope.style.setProperty('--k', k.toFixed(4));
  endBtn.dataset.sec = Math.ceil(rem / 1000);
  endBtn.classList.add('urgent');
  const now = Date.now();
  if (now - TIMER.fuseAt > 90) {
    TIMER.fuseAt = now;
    const r = rope.getBoundingClientRect();
    fx('ember', r.left + r.width * k, r.top + r.height / 2);
  }
  if (Math.random() < 0.25) sfx('fuse');
}

function hideRope() {
  if (!IN_BROWSER) return;
  TIMER.ropeShown = false;
  const rope = $('#rope');
  if (rope) rope.hidden = true;
  const endBtn = $('#endBtn');
  if (endBtn) {
    endBtn.classList.remove('urgent');
    delete endBtn.dataset.sec;
  }
}

/* ───────── 진행 ───────── */

function checkAbort(token) {
  if (token !== gameToken) throw new Aborted();
}

async function gameLoop(token) {
  let idx = G.players.findIndex((p) => p.role === 'lord');
  try {
    for (;;) {
      checkAbort(token);
      const p = G.players[idx];
      if (p.alive) {
        if (p.role === 'lord') {
          G.round++;
          if (G.round > 60) throw new GameOver('draw');
          if (G.round === SHOWDOWN_ROUND) {
            log(`── ${SHOWDOWN_ROUND}라운드: 결전! 이제부터 모두 베기를 1번 더 쓸 수 있습니다 ──`, 'sys');
            emit('banner', { text: '결전!', sub: '모두 베기 +1' });
            await sleep(1300);
          }
        }
        await takeTurn(p, token);
      }
      idx = (idx + 1) % G.players.length;
    }
  } catch (e) {
    if (e instanceof Aborted) return;
    if (e instanceof GameOver) {
      if (token !== gameToken) return;
      timerReset();
      spotClose();
      G.over = true;
      G.current = null;
      render();
      emit('over', { winner: e.winner });
      return;
    }
    console.error(e);
  }
}

async function takeTurn(p, token) {
  G.current = p;
  p.slashUsed = 0;
  p.extraSlash = p.rage;
  p.rage = 0;
  log(`── ${nm(p)}의 차례 ──`, 'turn');
  const n = 2 + (p.hero.id === 'zhangliao' ? 1 : 0);
  draw(p, n);
  render();
  emit('turnStart', { id: p.id, n });
  if (p.equip.farm) {
    G.discard.push(p.equip.farm);
    p.equip.farm = null;
    await sleep(500);
    draw(p, 3);
    log(`${nm(p)}: 둔전 수확 — 카드 3장`, 'skill');
    render();
    emit('drawn', { id: p.id, n: 3 });
    await sleep(500);
  }
  if (p.ctrl !== 'ai') {
    await sleep(700);
  } else {
    say(p, 'turn', 0.12);
    await sleep(400);
  }
  checkAbort(token);

  if (p.ctrl === 'local') await humanPhase(p, token);
  else if (p.ctrl === 'remote') await remotePhase(p, token);
  else await aiPhase(p, token);
  checkAbort(token);
  if (!p.alive) return;

  // 버리기
  const over = p.hand.length - handLimit(p);
  if (over > 0) {
    let chosen;
    if (p.ctrl === 'local') chosen = await humanDiscard(p, over, promptSec(15));
    else if (p.ctrl === 'remote') chosen = await remoteDiscard(p, over);
    else chosen = aiDiscard(p, over);
    checkAbort(token);
    for (const c of chosen) {
      p.hand.splice(p.hand.indexOf(c), 1);
      G.discard.push(c);
    }
    log(`${nm(p)}: 손패 ${over}장 버림 (${chosen.map((c) => CARDS[c.k].name).join(', ')})`);
    render();
    await burnFx(p, chosen);
  }
  if (p.hero.id === 'liubei' && p.hand.length < p.hp) {
    draw(p, 1);
    log('유비 [덕망]: 카드 1장을 뽑음', 'skill');
  }
  render();
}

async function playCard(p, card, target) {
  const def = CARDS[card.k];
  p.hand.splice(p.hand.indexOf(card), 1);

  if (def.type === 'equip') {
    const old = p.equip[def.slot];
    if (old) G.discard.push(old);
    p.equip[def.slot] = card;
    log(`${nm(p)}: 「${def.name}」 장착`);
    syncMingguang(p);
    render();
    spotOpen(p, card, null, `${def.name} 장착 — ${def.short}`);
    await sleep(450);
    fxE('equip', P(p), DEF(card.k));
    await sleep(650);
    spotClose();
    render();
    return;
  }

  G.discard.push(card);
  log(`${nm(p)} ▶ 「${def.name}」${target ? ` → ${nm(target)}` : ''}`, 'play');
  if (target) {
    noteAggression(p, target);
    if (card.k === 'slash' || card.k === 'duel') say(p, 'attack', 0.35);
  }
  if (['slash', 'duel', 'fire', 'ambush', 'steal', 'sabotage'].includes(card.k)) mood(p, 'angry', 1800);
  render();

  const aoe = card.k === 'fire' || card.k === 'ambush';
  spotOpen(p, card, target);
  await sleep(aoe ? 900 : 750);
  if (aoe || target) {
    // 중앙에 카드를 잠깐 보여 준 뒤 닫고, 실제 공격은 탁자 위 자리끼리 주고받는다
    spotClose();
    await sleep(150);
  }

  try {
    switch (card.k) {
      case 'slash':
        p.slashUsed++;
        await resolveSlash(p, target);
        break;
      case 'herb': {
        const amt = p.hero.id === 'huatuo' ? 2 : 1;
        heal(p, amt);
        if (amt === 2) log('화타 [의술]: 체력 2 회복', 'skill');
        break;
      }
      case 'feast':
        for (const q of alivePlayers()) heal(q, 1);
        break;
      case 'supply':
        draw(p, 2);
        render();
        emit('drawn', { id: p.id, n: 2 });
        await sleep(500);
        break;
      case 'kurou':
        // 제 살을 깎아 패를 얻는다 (체력이 1일 때는 못 씀)
        p.hp -= 1;
        log(`${nm(p)} [고육계]: 체력 1을 잃음 → ${p.hp}/${p.maxHp}`, 'dmg');
        mood(p, 'hurt', 1500);
        render();
        fxE('damage', P(p), 1, MINE(p));
        await sleep(450);
        draw(p, 3);
        render();
        emit('drawn', { id: p.id, n: 3 });
        await sleep(500);
        break;
      case 'levy': {
        draw(p, 3);
        render();
        emit('drawn', { id: p.id, n: 3 });
        await sleep(600);
        const n = Math.min(2, p.hand.length);
        if (!n) break;
        let chosen;
        if (p.ctrl === 'local') chosen = await humanDiscard(p, n, promptSec(15), '징발: 3장을 뽑았습니다.');
        else if (p.ctrl === 'remote') chosen = await remoteDiscard(p, n, '징발: 3장을 뽑았습니다.');
        else chosen = aiDiscard(p, n);
        for (const c of chosen) {
          p.hand.splice(p.hand.indexOf(c), 1);
          G.discard.push(c);
        }
        log(`${nm(p)} [징발]: ${chosen.map((c) => CARDS[c.k].name).join(', ')} 버림`);
        render();
        await burnFx(p, chosen);
        break;
      }
      case 'tuntian':
        // 내 앞에 깔아 둔다 (장비칸처럼 보이고, 탈취·교란의 대상이 된다)
        p.equip.farm = card;
        log(`${nm(p)}: 둔전을 일굼 — 다음 차례에 3장`);
        render();
        fxE('equip', P(p), DEF(card.k));
        await sleep(500);
        render();
        break;
      case 'fire':
      case 'ambush': {
        // 막을지는 모두에게 한꺼번에 묻고(각자 미리 고름), 공격은 한 명씩 차례로 들이받는다
        const fire = card.k === 'fire';
        const kind = fire ? 'dodge' : 'slash';
        const msg = `${nm(p)}의 ${fire ? '화공' : '기습'}! ${CARDS[kind].name}를 내시겠습니까?`;
        const order = othersInOrder(p).filter((q) => q.alive);
        const answers = new Map(await Promise.all(order.map(async (q) => (
          [q, q.hero.id === 'zhuge' ? null : await respond(q, kind, msg, 1, { quiet: true })]
        ))));
        for (const q of order) {
          if (!q.alive || !p.alive) continue;
          if (q.hero.id === 'zhuge') {
            log(`제갈량 [팔진]: ${fire ? '화공' : '기습'}을 피함`, 'skill');
            await strike(p, q);
            fxE('miss', P(q), '팔진!');
            await sleep(250);
            continue;
          }
          const ok = answers.get(q);
          const rattan = q.equip.armor && q.equip.armor.k === 'rattan';
          if (fire) {
            await strike(p, q);
            if (ok) { fxE('block', P(q)); await sleep(300); continue; }
            fxE('burnHit', P(q));
            if (rattan) log(`${nm(q)}의 등갑에 불이 붙었다! 피해 +1`, 'skill');
            await damage(q, (p.hero.id === 'zhouyu' ? 2 : 1) + (rattan ? 1 : 0), p);
          } else {
            if (!ok && rattan && Math.random() < 0.5) {
              log(`${nm(q)}의 등갑이 기습을 막았다`, 'skill');
              await strike(p, q);
              fxE('block', P(q), '등갑!');
              await sleep(250);
              continue;
            }
            if (ok) { await counter(q, p); continue; }
            await strike(p, q);
            fxE('slash', P(q));
            await damage(q, 1, p);
          }
        }
        break;
      }
      case 'duel':
        await resolveDuel(p, target);
        break;
      case 'steal': {
        await markPair(p, target);
        const x = await choosePick(p, target, '빼앗기');
        if (x) {
          await stealFx(p, target, x);
          // 손패에서 뺏은 카드는 두 사람만 무엇인지 안다
          const base = `${nm(p)}: ${nm(target)}에게서 카드 1장을 빼앗음`;
          const named = `${base} (${CARDS[x.c.k].name})`;
          if (x.from === 'hand') log(named, '', { ids: [p.id, target.id], alt: base });
          else log(named);
        }
        break;
      }
      case 'sabotage': {
        await markPair(p, target);
        const x = await choosePick(p, target, '부수기');
        if (x) {
          G.discard.push(x.c);
          log(`${nm(target)}의 ${CARDS[x.c.k].name}이(가) 파괴됨`);
          render();
          await shatterFx(target, x);
        }
        break;
      }
    }
    if (G.spot) {
      render();
      await sleep(600); // 결과를 중앙에서 잠깐 보여줌
    }
  } finally {
    spotClose();
    clearPair();
  }
  if (def.type === 'tactic' && p.hero.id === 'luxun' && p.alive) {
    draw(p, 1);
    log('육손 [지략]: 카드 1장을 뽑음', 'skill');
    render();
    emit('drawn', { id: p.id, n: 1 });
  }
  render();
  await sleep(200);
}

function heal(p, n) {
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + n);
  if (p.hp > before) {
    log(`${nm(p)} 체력 회복 (${p.hp}/${p.maxHp})`, 'heal');
    mood(p, 'smile', 1500);
    render();
    fxE('heal', P(p), p.hp - before);
  }
}

/** 탁자 위에서 a 의 초상이 커지며 b 에게 날아가 내리찍는다. 부딪히는 순간까지 기다린다.
 * repel 이면 b 가 제자리에서 맞받아쳐 a 가 튕겨 나간다 */
/** 탈취·교란: 쓰는 사람과 당하는 사람의 자리를 키우고 화살표로 잇는다 (끝날 때 clearPair) */
async function markPair(p, t) {
  G.fx[p.id] = 'pk-from';
  G.fx[t.id] = 'pk-to';
  render();
  await sleep(700);
}
function clearPair() {
  if (!G) return;
  for (const k of Object.keys(G.fx)) if (G.fx[k] === 'pk-from' || G.fx[k] === 'pk-to') delete G.fx[k];
  render();
}
async function strike(a, b, repel = false) {
  // 맞받아치기는 둘이 함께 움직이는 걸 볼 수 있게 조금 길게 (빠른 진행에서도 1초는 준다)
  // 때리는 연출은 연출 속도 설정과 상관없이 늘 같은 빠르기 (AI끼리만 남았을 때의 빨리 감기만 따른다)
  const ff = pace() / speedMul();
  const d = Math.round((repel ? Math.max(1000, 1300 * ff) : 900 * ff));
  const hit = sleep((d * (repel ? 0.5 : 0.58)) / pace()); // sleep 이 pace 를 곱하므로 나눠 둔다
  fxE('lunge', P(a), P(b), d, repel);
  await hit;
}
/** 되받아치기: a 가 b 를 치러 오지만 b 가 제자리에서 맞받아친다 (피해 없음) */
async function counter(b, a, label = '되받아침!') {
  await strike(a, b, true);
  fxE('clang');
  fxE('miss', P(a), label);
  await sleep(300);
}

async function resolveSlash(p, t) {
  if (t.hero.id === 'diaochan' && Math.random() < 0.3) {
    log('초선 [경국]: 베기가 빗나갔다', 'skill');
    await strike(p, t);
    fxE('miss', P(t), '경국!');
    await sleep(300);
    return;
  }
  const ar = t.equip.armor && t.equip.armor.k;
  const guard = ar === 'armor' ? 0.35 : ar === 'rattan' ? 0.5 : 0;
  if (guard && Math.random() < guard) {
    log(`${nm(t)}의 ${CARDS[ar].name}이 베기를 막았다`, 'skill');
    await strike(p, t);
    fxE('block', P(t), `${CARDS[ar].name}!`);
    await sleep(300);
    return;
  }
  const ok = await respond(t, 'dodge', `${nm(p)}의 베기! 막기를 내시겠습니까?`, 1, { quiet: true });
  // 초상을 들어 올려 상대에게 내리찍는다 — 부딪히는 순간에 막거나 맞는다
  await strike(p, t);
  if (ok) {
    fxE('block', P(t));
    await sleep(350);
    return;
  }
  fxE('slash', P(t));
  await sleep(180);
  await damage(t, 1, p);
  if (p.hero.id === 'caocao' && p.alive && t.alive) {
    const x = takeRandom(t);
    if (x) {
      log(`조조 [패도]: ${nm(t)}의 카드 1장을 빼앗음`, 'skill');
      await stealFx(p, t, x);
    }
  }
}

async function resolveDuel(p, t) {
  let attacker = p;
  let defender = t;
  for (;;) {
    const need = attacker.hero.id === 'guanyu' ? 2 : 1;
    const ok = await respond(
      defender, 'slash',
      `${nm(attacker)}와(과) 일기토! 베기 ${need}장을 내시겠습니까?`, need, { quiet: true },
    );
    if (!ok) {
      await strike(attacker, defender);
      fxE('slash', P(defender));
      await sleep(180);
      await damage(defender, 1, attacker);
      return;
    }
    // 베기를 내면 상대에게 되받아친다 — 이제 공수가 바뀐다
    await counter(defender, attacker, '응수!');
    [attacker, defender] = [defender, attacker];
  }
}

async function respond(q, kind, msg, count = 1, opt = {}) {
  if (kind === 'dodge' && q.hero.id === 'lubu') {
    if (q.ctrl !== 'ai') log('여포 [광전]: 막기를 쓸 수 없습니다', 'skill');
    return false;
  }
  const cards = q.hand.filter((c) => c.k === kind);
  if (cards.length < count) return false;
  let use = true;
  if (q.ctrl !== 'ai') {
    const yes = `${CARDS[kind].name}${count > 1 ? ` ${count}장` : ''} 내기`;
    const sub = `손에 ${CARDS[kind].name} ${cards.length}장 · 시간이 끝나면 자동으로 냅니다`;
    const sec = promptSec(12);
    if (q.ctrl === 'local') {
      use = await askHuman(fmt(msg), [{ label: yes, value: true }, { label: '내지 않음', value: false }], sub, sec);
    } else {
      const v = await askRemote(q, 'respond', { msg, yes, sub, sec }, sec);
      use = v !== false; // 시간 초과·연결 끊김이면 자동으로 낸다
    }
  }
  if (!use) return false;
  for (let i = 0; i < count; i++) {
    q.hand.splice(q.hand.indexOf(cards[i]), 1);
    G.discard.push(cards[i]);
  }
  log(`${nm(q)}: 「${CARDS[kind].name}」${count > 1 ? ` ×${count}` : ''}`);
  if (kind === 'dodge' && q.hero.id === 'zhaoyun') {
    draw(q, 1);
    log('조운 [철벽]: 카드 1장을 뽑음', 'skill');
  }
  render();
  mood(q, kind === 'dodge' ? 'smile' : 'angry', 1200);
  if (opt.quiet) return true; // 연출은 부른 쪽이 부딪히는 순간에 보여 준다
  if (kind === 'dodge') fxE('block', P(q));
  else fxE('miss', P(q), '응수!');
  await sleep(450);
  return true;
}

async function damage(t, n, src) {
  if (n >= 2 && t.equip.armor && t.equip.armor.k === 'scale') {
    log(`${nm(t)}의 어린갑: 피해 ${n} → 1`, 'skill');
    fxE('block', P(t), '어린갑!');
    n = 1;
  }
  t.hp -= n;
  log(`${nm(t)} 피해 ${n} → 체력 ${Math.max(0, t.hp)}/${t.maxHp}`, 'dmg');
  if (t.hero.id === 'zhangfei') t.rage++;
  if (t.hp > 0) mood(t, 'hurt', 1800);
  G.fx[t.id] = 'hit';
  render();
  fxE('damage', P(t), n, MINE(t));
  setTimeout(() => { if (G) { delete G.fx[t.id]; render(); } }, 500);
  await sleep(450);
  if (t.hp > 0) {
    say(t, 'hurt', 0.3);
    return;
  }
  while (t.hp <= 0) {
    const h = t.hand.find((c) => c.k === 'herb');
    if (!h) break;
    t.hand.splice(t.hand.indexOf(h), 1);
    G.discard.push(h);
    const amt = t.hero.id === 'huatuo' ? 2 : 1;
    t.hp = Math.min(t.hp + amt, t.maxHp);
    log(`${nm(t)}: 약초로 버팀 (체력 ${Math.max(0, t.hp)})`, 'heal');
    render();
    fxE('heal', P(t), amt);
    await sleep(400);
  }
  if (t.hp <= 0) await kill(t, src);
}

/* ───────── 유언: 장수가 쓰러질 때 한 번 ───────── */

const nextAliveAfter = (p) => othersInOrder(p).find((q) => q.alive) || null;
async function dropRandomHand(q, n) {
  const out = [];
  for (let i = 0; i < n && q.hand.length; i++) out.push(q.hand.splice(rand(q.hand.length), 1)[0]);
  if (!out.length) return out;
  G.discard.push(...out);
  render();
  await burnFx(q, out);
  return out;
}
const LAST_WORDS = {
  async liubei(t) {
    const q = nextAliveAfter(t);
    if (!q || !t.hand.length) return false;
    const n = t.hand.length;
    q.hand.push(...t.hand);
    t.hand = [];
    log(`${nm(q)}: 손패 ${n}장을 물려받음`);
    render();
    emit('drawn', { id: q.id, n });
    return true;
  },
  async guanyu(t, src) {
    if (!src || !src.alive || !src.equip.weapon) return false;
    const w = src.equip.weapon;
    src.equip.weapon = null;
    G.discard.push(w);
    log(`${nm(src)}의 ${CARDS[w.k].name}이(가) 부서짐`);
    render();
    await shatterFx(src, { c: w, from: 'weapon' });
    return true;
  },
  async zhangfei(t, src) {
    if (!src || !src.alive) return false;
    fxE('slash', P(src));
    await damage(src, 1, t);
    return true;
  },
  async zhaoyun() {
    const lord = lordOf();
    if (!lord.alive || lord.hp >= lord.maxHp) return false;
    heal(lord, 1);
    return true;
  },
  async zhuge(t, src) {
    if (!src || !src.alive || !src.hand.length) return false;
    const out = await dropRandomHand(src, 2);
    log(`${nm(src)}: 손패 ${out.length}장을 버림`);
    return true;
  },
  async huangzhong(t) {
    const q = nextAliveAfter(t);
    if (!q) return false;
    draw(q, 2);
    log(`${nm(q)}: 카드 2장을 뽑음`);
    render();
    emit('drawn', { id: q.id, n: 2 });
    return true;
  },
  async caocao(t) {
    let any = false;
    for (const q of othersInOrder(t)) {
      if (!q.alive || !q.hand.length) continue;
      await dropRandomHand(q, 1);
      any = true;
    }
    if (any) log('모두 손패 1장씩 버림');
    return any;
  },
  async simayi(t, src) {
    if (!src || !src.alive || src.revealed || src.role === 'lord') return false;
    src.revealed = true;
    log(`${nm(src)}의 정체가 드러남 — ${ROLES[src.role].name}`, 'death');
    render();
    fxE('tag', P(src), `정체: ${ROLES[src.role].name}`, 'gold');
    return true;
  },
  async zhangliao(t, src) {
    if (!src || !src.alive) return false;
    const out = src.hand.filter((c) => c.k === 'slash');
    if (!out.length) return false;
    src.hand = src.hand.filter((c) => c.k !== 'slash');
    G.discard.push(...out);
    log(`${nm(src)}: 베기 ${out.length}장을 버림`);
    render();
    await burnFx(src, out);
    return true;
  },
  async sunquan(t) {
    const wu = alivePlayers().filter((q) => q.hero.faction === '오' && q.hp < q.maxHp);
    if (wu.length) { for (const q of wu) heal(q, 1); return true; }
    return LAST_WORDS.huangzhong(t);
  },
  async zhouyu(t) {
    const pool = shuffle(alivePlayers().slice()).slice(0, 2);
    if (!pool.length) return false;
    for (const q of pool) {
      if (!q.alive) continue;
      fxE('burnHit', P(q));
      await damage(q, 1, t);
    }
    return true;
  },
  async luxun(t, src) {
    const n = Math.min(3, t.hand.length);
    if (!src || !src.alive || !n || !src.hand.length) return false;
    const out = await dropRandomHand(src, n);
    log(`${nm(src)}: 손패 ${out.length}장을 버림`);
    return true;
  },
  async lubu(t, src) {
    if (!src || !src.alive) return false;
    const eq = Object.keys(t.equip).filter((k) => t.equip[k]).map((k) => { const c = t.equip[k]; t.equip[k] = null; return c; });
    if (!eq.length) return false;
    src.hand.push(...eq);
    log(`${nm(src)}: ${eq.map((c) => CARDS[c.k].name).join(', ')}을(를) 얻음`);
    render();
    emit('drawn', { id: src.id, n: eq.length });
    return true;
  },
  async diaochan(t, src) {
    if (!src || !src.alive) return false;
    const q = othersInOrder(src).find((x) => x.alive && x !== t);
    if (!q) return false;
    log(`${nm(src)}와(과) ${nm(q)}의 일기토!`);
    await resolveDuel(src, q);
    return true;
  },
  async huatuo() {
    const hurt = alivePlayers().filter((q) => q.hp < q.maxHp);
    if (!hurt.length) return false;
    for (const q of hurt) heal(q, 1);
    return true;
  },
};

async function lastWords(t, src) {
  const h = t.hero;
  const f = LAST_WORDS[h.id];
  if (!f) return;
  log(`${nm(t)}의 유언 [${h.last}]: ${h.lastDesc}`, 'skill');
  emit('banner', { text: `${h.name}의 유언 · ${h.last}`, sub: h.lastDesc });
  await sleep(900);
  const did = await f(t, src);
  if (!did) log('…그러나 아무 일도 일어나지 않았다', 'skill');
  render();
  await sleep(400);
}

async function kill(t, src) {
  say(t, 'die', 1);
  t.alive = false;
  t.revealed = true;
  t.hp = 0;
  log(`${nm(t)} 전사 — 정체는 ${ROLES[t.role].name}`, 'death');
  if (t.ctrl !== 'ai') emit('toast', { text: '전사했습니다. 남은 싸움을 지켜봅니다…', to: t.id });
  render();
  fxE('death', P(t));
  await sleep(800);
  // 판이 이미 끝났으면 유언 없이 끝낸다
  if (!winnerNow()) await lastWords(t, src && src !== t ? src : null);
  G.discard.push(...t.hand);
  t.hand = [];
  for (const s of Object.keys(t.equip)) {
    if (t.equip[s]) G.discard.push(t.equip[s]);
    t.equip[s] = null;
  }
  render();
  checkWin(src);
  if (src && src.alive) {
    if (t.role === 'rebel') {
      draw(src, 3);
      log(`${nm(src)}: 반군 처치 보상으로 카드 3장`, 'sys');
      render();
      emit('drawn', { id: src.id, n: 3 });
      fxE('tag', P(src), '처치 보상 +3장', 'gold');
      await sleep(500);
    }
    if (t.role === 'guard' && src.role === 'lord') {
      G.discard.push(...src.hand);
      src.hand = [];
      for (const s of Object.keys(src.equip)) {
        if (src.equip[s]) G.discard.push(src.equip[s]);
        src.equip[s] = null;
      }
      log(`${nm(src)}: 호위장을 죽인 벌로 모든 카드를 잃음`, 'sys');
      render();
      fxE('tag', P(src), '호위장 처치 벌칙!');
      await sleep(500);
    }
    say(src, 'kill', 0.6);
    mood(src, 'smile', 2000);
  }
  render();
}

function winnerNow() {
  const alive = alivePlayers();
  const lord = lordOf();
  if (!lord.alive) return alive.length === 1 && alive[0].role === 'schemer' ? 'schemer' : 'rebel';
  if (!alive.some((p) => p.role === 'rebel' || p.role === 'schemer')) return 'lord';
  return null;
}

function checkWin(src) {
  const alive = alivePlayers();
  const w = winnerNow();
  if (!w) return;
  const winners = alive.filter((p) => p.ctrl === 'ai' && (w === 'schemer' ? p.role === 'schemer' : TEAM[p.role] === w));
  const speaker = src && winners.includes(src) ? src : winners[0];
  if (speaker) say(speaker, 'win', 1);
  for (const p of alive) if (w === 'schemer' ? p.role === 'schemer' : TEAM[p.role] === w) mood(p, 'smile', 600000);
  throw new GameOver(w);
}

/* ───────── AI ───────── */

const CARD_VALUE = {
  herb: 9, dodge: 7, supply: 6, slash: 5, duel: 5, steal: 4, fire: 4, ambush: 4,
  feast: 3, sabotage: 3, crossbow: 3, bow: 3, spear: 2, sword: 2, armor: 3, horse: 2, scout: 2,
  kurou: 4, levy: 5, tuntian: 5, rattan: 3, scale: 3, mingguang: 4,
};
const ARMOR_RANK = { armor: 1, rattan: 2, scale: 2, mingguang: 3 };

function aiDiscard(p, n) {
  return [...p.hand].sort((a, b) => CARD_VALUE[a.k] - CARD_VALUE[b.k]).slice(0, n);
}

function aiChoose(p) {
  const find = (k) => p.hand.find((c) => c.k === k);
  const slashes = p.hand.filter((c) => c.k === 'slash').length;

  // 1. 장비
  for (const c of p.hand) {
    const d = CARDS[c.k];
    if (d.type !== 'equip') continue;
    const cur = p.equip[d.slot];
    if (!cur) return { card: c };
    if (d.slot === 'armor' && (ARMOR_RANK[c.k] || 0) > (ARMOR_RANK[cur.k] || 0)) return { card: c };
    if (d.slot === 'weapon' && cur.k !== c.k) {
      const curCross = cur.k === 'crossbow';
      if (c.k === 'crossbow' && slashes >= 3) return { card: c };
      if (!curCross && c.k !== 'crossbow' && d.range > CARDS[cur.k].range) return { card: c };
      if (curCross && slashes <= 1 && c.k !== 'crossbow') return { card: c };
    }
  }
  // 2. 회복·보급
  if (p.hp < p.maxHp && find('herb')) return { card: find('herb') };
  if (find('supply')) return { card: find('supply') };
  if (find('tuntian') && !p.equip.farm) return { card: find('tuntian') };
  if (find('levy')) return { card: find('levy') };
  if (find('kurou') && p.hp >= 3 && (p.hp >= p.maxHp - 1 || p.hand.some((c) => c.k === 'herb'))) return { card: find('kurou') };

  const others = alivePlayers().filter((q) => q !== p);
  const enemies = others
    .filter((q) => hostility(p, q) > 0.4)
    .sort((a, b) => hostility(p, b) - hostility(p, a) || a.hp - b.hp);
  const friends = others.filter((q) => hostility(p, q) < -0.4);

  if (find('feast') && p.hp < p.maxHp && (p.role === 'lord' || friends.length >= enemies.length)) {
    return { card: find('feast') };
  }
  if (!enemies.length) return null;

  // 3. 공격 계략
  for (const k of ['fire', 'ambush']) {
    const c = find(k);
    if (c && enemies.length > friends.length) return { card: c };
  }
  const st = find('steal');
  if (st) {
    const t = enemies.find((q) => targetsFor(p, st).includes(q));
    if (t) return { card: st, target: t };
  }
  const sb = find('sabotage');
  if (sb) {
    const t = enemies.find((q) => targetsFor(p, sb).includes(q));
    if (t) return { card: sb, target: t };
  }
  const du = find('duel');
  if (du && (slashes >= 1 || enemies[0].hp === 1)) return { card: du, target: enemies[0] };

  // 4. 베기
  const sl = find('slash');
  if (sl) {
    const ts = targetsFor(p, sl);
    const t = enemies.find((q) => ts.includes(q));
    if (t) return { card: sl, target: t };
  }
  return null;
}

async function aiPhase(p, token) {
  for (let i = 0; i < 30 && p.alive; i++) {
    const act = aiChoose(p);
    if (!act) break;
    // 이것저것 만지작거리다 낼 카드를 들어 올린다 (다른 사람에게 힌트)
    const n = p.hand.length;
    if (n > 1 && Math.random() < 0.7) { emit('peek', { id: p.id, i: rand(n) }); await sleep(220); }
    emit('peek', { id: p.id, i: p.hand.indexOf(act.card) });
    await sleep(380);
    emit('peek', { id: p.id, i: -1 });
    checkAbort(token);
    await playCard(p, act.card, act.target);
    checkAbort(token);
  }
}

/* ───────── 사람 입력 ───────── */

let actionResolver = null;

function waitHumanAction() {
  return new Promise((r) => {
    actionResolver = r;
    G.ui.awaiting = true;
    render();
  });
}
function submitAction(a) {
  if (isGuest()) { guestSubmit(a); return; }
  if (!actionResolver) return;
  const r = actionResolver;
  actionResolver = null;
  G.ui.awaiting = false;
  G.ui.selected = null;
  r(a);
}

// 온라인에서는 자리를 비운 사람 때문에 판이 멈추지 않게 시간 제한을 끌 수 없다
const turnSec = () => settings.timer || (NETW()?.role ? 60 : 0);
const promptSec = (sec) => (turnSec() ? sec : 0);

async function humanPhase(p, token) {
  G.turnExpired = false;
  timerStart('turn', turnSec(), () => {
    G.turnExpired = true;
    toast('시간 초과! 턴이 끝납니다');
    if (actionResolver) submitAction({ type: 'end' });
  });
  try {
    for (;;) {
      const a = await waitHumanAction();
      checkAbort(token);
      if (a.type === 'end') break;
      TIMER.hold = true;
      try { await playCard(p, a.card, a.target); } finally { TIMER.hold = false; }
      checkAbort(token);
      if (!p.alive || G.turnExpired) break;
    }
  } finally {
    timerStop('turn');
  }
}

function humanDiscard(p, n, sec, why) {
  return new Promise((res) => {
    const picked = new Set();
    const finish = (cards) => {
      timerStop('prompt');
      closeModal();
      PROMPT.cancel = null;
      res(cards);
    };
    PROMPT.cancel = () => finish(aiDiscard(p, n));
    timerStart('prompt', sec, () => finish(aiDiscard(p, n)));
    const paint = () => {
      openModal(`
        <h2>손패 버리기</h2>
        <p class="sub">${why || `손패 한도는 ${handLimit(p)}장입니다.`} ${n}장을 골라 버리세요.${sec ? ' 시간이 끝나면 자동으로 고릅니다.' : ''}</p>
        ${sec ? ptimerHTML() : ''}
        <div class="pick">${p.hand.map((c) => cardHTML(c, { pick: picked.has(c.id) })).join('')}</div>
        <button class="primary big" data-act="ok" ${picked.size === n ? '' : 'disabled'}>버리기 (${picked.size}/${n})</button>`);
      setModalHandler((e) => {
        const cardEl = e.target.closest('[data-cid]');
        if (cardEl) {
          const id = +cardEl.dataset.cid;
          if (picked.has(id)) picked.delete(id);
          else {
            // 다 고른 상태에서 다른 카드를 누르면 가장 먼저 고른 것을 빼고 바꾼다
            if (picked.size >= n) picked.delete(picked.values().next().value);
            picked.add(id);
          }
          sfx('select');
          paint();
          return;
        }
        if (e.target.closest('[data-act="ok"]') && picked.size === n) {
          finish(p.hand.filter((c) => picked.has(c.id)));
        }
      });
    };
    paint();
  });
}

function askHuman(msg, options, sub = '', sec = 0) {
  return new Promise((res) => {
    const finish = (v) => {
      timerStop('prompt');
      closeModal();
      PROMPT.cancel = null;
      res(v);
    };
    PROMPT.cancel = () => finish(options[0].value);
    timerStart('prompt', sec, () => finish(options[0].value));
    openModal(`
      <p class="ask">${msg}</p>
      ${sub ? `<p class="sub">${sub}</p>` : ''}
      ${sec ? ptimerHTML() : ''}
      <div class="btns">${options.map((o, i) => `<button data-opt="${i}" class="${i === 0 ? 'primary' : ''}">${o.label}</button>`).join('')}</div>`, 'ask');
    setModalHandler((e) => {
      const b = e.target.closest('[data-opt]');
      if (!b) return;
      finish(options[+b.dataset.opt].value);
    });
  });
}

/* ───────── 다른 폰의 사람 (방장 쪽) ─────────
 * 참가자에게 질문을 보내고 답을 기다린다. 시간이 지나거나 연결이 끊기면 null. */

let askSeq = 0;
const pendingAsks = new Map(); // 질문 번호 → { peer, done }

/** p: { ctrl: 'remote', peer } — 게임 전 장수 고르기에서도 쓴다 */
function askRemote(p, kind, data, sec) {
  const N = NETW();
  if (!N || N.role !== 'host' || p.ctrl !== 'remote' || !p.peer || !N.conns.has(p.peer)) return Promise.resolve(null);
  return new Promise((res) => {
    const rid = ++askSeq;
    let timer = 0;
    const done = (v) => {
      if (!pendingAsks.has(rid)) return;
      pendingAsks.delete(rid);
      clearTimeout(timer);
      res(v);
    };
    // 참가자 화면의 타이머보다 조금 더 기다려 준다 (전송 지연)
    if (sec) timer = setTimeout(() => { N.send(p.peer, { t: 'cancel', rid }); done(null); }, sec * 1000 + 2500);
    pendingAsks.set(rid, { peer: p.peer, done });
    flushState();
    N.send(p.peer, { t: 'ask', rid, kind, ...data });
  });
}
function answerAsk(peer, rid, v) {
  const a = pendingAsks.get(rid);
  if (a && a.peer === peer) a.done(v);
}
function dropAsks(peer) {
  for (const a of [...pendingAsks.values()]) if (peer === undefined || a.peer === peer) a.done(null);
}

async function remotePhase(p, token) {
  const sec = turnSec();
  let end = Date.now() + sec * 1000;
  for (let guard = 0; guard < 60; guard++) {
    const left = sec ? (end - Date.now()) / 1000 : 0;
    if (sec && left <= 0) break;
    const a = await askRemote(p, 'act', { sec: left }, left);
    checkAbort(token);
    if (!a || a.type !== 'play') break;
    // 참가자 화면의 상태가 늦었을 수 있으니 방장 쪽에서 다시 확인한다
    const card = p.hand.find((c) => c.id === a.cid);
    if (!card || !canPlay(p, card)) continue;
    const ts = targetsFor(p, card);
    const target = ts ? ts.find((q) => q.id === a.tid) : undefined;
    if (ts && !target) continue;
    const t0 = Date.now();
    await playCard(p, card, target);
    end += Date.now() - t0; // 카드 효과가 진행된 시간은 턴 시간에서 빼지 않는다
    checkAbort(token);
    if (!p.alive || p.ctrl !== 'remote') break;
  }
  if (p.ctrl === 'ai' && p.alive) await aiPhase(p, token); // 도중에 나가면 남은 턴은 AI가
}

async function remoteDiscard(p, n, why) {
  const ids = await askRemote(p, 'discard', { n, limit: handLimit(p), why, sec: promptSec(15) }, promptSec(15));
  const set = new Set(Array.isArray(ids) ? ids : []);
  const cards = p.hand.filter((c) => set.has(c.id));
  return cards.length === n ? cards : aiDiscard(p, n);
}

/* ───────── 참가자 쪽: 방장의 질문에 답하기 ───────── */

const PROMPT = { rid: 0, cancel: null };

function guestAnswer(rid, v) { globalThis.NET.toHost({ t: 'answer', rid, v }); }

async function onGuestAsk(m) {
  if (!G && m.kind !== 'hero') return;
  PROMPT.rid = m.rid;
  if (m.kind === 'act') {
    G.ui.awaiting = true;
    G.ui.rid = m.rid;
    G.ui.selected = null;
    G.turnExpired = false;
    timerStart('turn', m.sec, () => { toast('시간 초과! 턴이 끝납니다'); guestSubmit({ type: 'end' }); });
    PROMPT.cancel = () => { G.ui.awaiting = false; G.ui.selected = null; timerStop('turn'); render(); };
    render();
    return;
  }
  if (m.kind === 'respond') {
    const v = await askHuman(fmt(m.msg), [{ label: m.yes, value: true }, { label: '내지 않음', value: false }], m.sub, m.sec);
    if (PROMPT.rid === m.rid) guestAnswer(m.rid, v);
    return;
  }
  if (m.kind === 'pick') {
    const i = await localPick(m.sec);
    if (PROMPT.rid === m.rid) guestAnswer(m.rid, i);
    return;
  }
  if (m.kind === 'discard') {
    const cards = await humanDiscard(meP(), m.n, m.sec, m.why);
    if (PROMPT.rid === m.rid) guestAnswer(m.rid, cards.map((c) => c.id));
    return;
  }
  if (m.kind === 'hero') {
    const id = await pickHero(m.role, m.options.map((h) => HEROES.find((x) => x.id === h)), m.sec);
    if (PROMPT.rid === m.rid) guestAnswer(m.rid, id);
    if (!G) showWaiting('다른 장수들이 고르는 중…');
  }
}

function onGuestCancel(rid) {
  if (PROMPT.rid !== rid) return;
  PROMPT.rid = 0; // 이미 늦었으니 답을 보내지 않는다
  const c = PROMPT.cancel;
  PROMPT.cancel = null;
  if (c) c();
}

function guestSubmit(a) {
  if (!G || !G.ui.awaiting) return;
  const rid = G.ui.rid;
  G.ui.awaiting = false;
  G.ui.selected = null;
  PROMPT.cancel = null;
  timerStop('turn');
  guestAnswer(rid, a.type === 'end' ? { type: 'end' } : { type: 'play', cid: a.card.id, tid: a.target ? a.target.id : null });
  render();
}

/* ───────── 화면 ───────── */

function hearts(p) {
  let s = '';
  for (let i = 0; i < p.maxHp; i++) s += `<i class="hp-pip${i < p.hp ? ' on' : ''}"></i>`;
  return s;
}

function equipIcons(p) {
  return Object.values(p.equip).filter(Boolean)
    .map((c) => `<span class="eq t-${CARDS[c.k].type}" title="${CARDS[c.k].name}">${icon(c.k)}</span>`).join('');
}

function roleBadge(p, show) {
  return show
    ? `<span class="role r-${p.role}">${ROLES[p.role].name}</span>`
    : '<span class="role r-unknown">?</span>';
}

/** 하스스톤처럼 초상 왼쪽 아래에 붙는 무기 표시: 무기 그림 + 사거리 */
function weaponBadge(p) {
  const w = p.equip.weapon;
  if (!w) return '';
  const d = CARDS[w.k];
  const rapid = w.k === 'crossbow';
  return `<span class="wpn${rapid ? ' rapid' : ''}" data-info="${w.k}">${icon(w.k)}<b>${range(p)}</b>${rapid ? '<i>連</i>' : ''}</span>`;
}
/** 무기 말고 다른 장비(갑옷·말·척후)는 작은 그림으로 */
/** 무기 말고 다른 장비(갑옷·말·척후): 자리 카드 바깥 옆에 작은 카드로 세로로 늘어놓는다 */
function gearIcons(p) {
  return ['armor', 'horse', 'scout', 'farm'].map((s) => p.equip[s]).filter(Boolean)
    .map((c) => `<span class="gcard g-${c.k}" data-info="${c.k}">${icon(c.k)}<i class="gh">${CARDS[c.k].han}</i><b>${CARDS[c.k].name}</b></span>`).join('');
}

/** 정체가 드러나 같은 편이 확실한 사람 (호위장에게 군주, 드러난 같은 편 등). 야심가는 같은 편이 없다 */
function isAlly(me, p) {
  if (!me || !p || p === me) return false;
  if (!(p.role === 'lord' || p.revealed || G.over)) return false;
  const side = (r) => (r === 'lord' || r === 'guard' ? 'loyal' : r === 'rebel' ? 'rebel' : null);
  return side(me.role) !== null && side(me.role) === side(p.role);
}

/** innerHTML 을 바꾸되, 같은 초상 그림(<img data-por>)은 원래 요소를 다시 끼운다.
 *  휴대폰은 그림 요소를 새로 만들 때마다 한 프레임 동안 비어 보여 진영색 바탕이 깜빡였다 */
/** 바뀐 곳만 고쳐 쓰는 다시 그리기.
 * innerHTML 로 통째로 갈면 아이폰(WebKit)이 그림을 떼었다 붙이면서 한순간 비워 깜빡이므로,
 * 같은 자리의 같은 태그는 그대로 두고 속성·글자만 바꾼다. 초상 그림이 바뀔 때는 준비된 뒤에 바꾼다(swapSrc). */
function morphNode(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  // data-want·data-f 는 그림 바꾸기 중의 표시라 그대로 둔다
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name) && at.name !== 'data-want' && at.name !== 'data-f') a.removeAttribute(at.name);
  for (const at of [...b.attributes]) {
    if (a.getAttribute(at.name) === at.value) continue;
    if (a.tagName === 'IMG' && at.name === 'src' && a.dataset.por) swapSrc(a, at.value);
    else a.setAttribute(at.name, at.value);
  }
  morphChildren(a, b);
}
function morphChildren(a, b) {
  const an = [...a.childNodes];
  const bn = [...b.childNodes];
  for (let i = 0; i < bn.length; i++) {
    const x = an[i];
    const y = bn[i];
    if (!x) { a.appendChild(y); continue; }
    const same = x.nodeType === y.nodeType && x.nodeName === y.nodeName
      && (x.nodeType !== 1 || (x.getAttribute('data-pid') === y.getAttribute('data-pid') && x.getAttribute('data-por') === y.getAttribute('data-por')));
    if (same) morphNode(x, y);
    else a.replaceChild(y, x);
  }
  for (let i = bn.length; i < an.length; i++) an[i].remove();
}
function setHTMLKeepImgs(box, html) {
  const t = document.createElement(box.tagName);
  t.innerHTML = html;
  morphChildren(box, t);
}

function seatHTML(p, me, targets, angle, spot) {
  const cls = ['seat', FACTION_CLASS[p.hero.faction]];
  if (!p.alive) cls.push('dead');
  if (G.current === p) cls.push('active');
  if (targets) cls.push(targets.has(p.id) ? 'targetable' : 'dim');
  if (HAND.drag && HAND.drag.target === p) cls.push('drop');
  if (G.fx[p.id]) cls.push(G.fx[p.id]);
  // 카드를 고르는 중(탈취·교란): 가져가는 사람과 당하는 사람을 탁자 위에서도 표시
  if (PICK && PICK.id === p.id) cls.push('pk-from');
  if (PICK && PICK.tid === p.id) cls.push('pk-to');
  const show = p.role === 'lord' || p.revealed || G.over;
  const mine = p === me;
  if (mine) cls.push('mine');
  else if (isAlly(me, p)) cls.push('ally');
  const d = !mine && p.alive && me.alive ? dist(me, p) : null;
  const reach = d !== null && d <= range(me);
  if (reach) cls.push('inreach');
  const rad = (angle * Math.PI) / 180;
  const [sx, sy] = spot || [0.5 + 0.5 * Math.cos(rad), 0.5 - 0.5 * Math.sin(rad)];
  const pos = `--x:${(sx * 100).toFixed(2)}%;--y:${(sy * 100).toFixed(2)}%`;
  return `<div class="${cls.join(' ')}" data-pid="${p.id}" style="${pos}">
    <div class="tok">
      <div class="por">${portraitHTML(p.hero, p)}</div>
      ${weaponBadge(p)}
      <span class="tok-cnt" title="손패"><i class="mback"></i>${p.hand.length}</span>
    </div>
    <span class="seat-nick${mine ? ' mine' : ''}"${nickStyle(nickColor(p, mine))}>${esc(p.nick || (mine ? myNick() : 'AI'))}</span>
    <div class="nm"><b>${p.hero.name}</b>${roleBadge(p, show || mine)}</div>
    <div class="hp">${hearts(p)}</div>
    ${G.current === p && !mine && p.alive && !G.over ? fanHTML(p) : ''}
    ${gearIcons(p) ? `<div class="gear${Math.cos(rad) > 0.35 ? ' left' : ''}">${gearIcons(p)}</div>` : ''}
    <div class="meta">${d !== null ? `<span class="dist${reach ? ' reach' : ''}">${reach ? '⚔ ' : ''}거리 ${d}</span>` : ''}${mine ? `<span class="mystat">사거리 ${range(p)} · 베기 ${p.slashUsed}/${slashLimit(p) > 50 ? '∞' : slashLimit(p)}</span>` : ''}</div>
  </div>`;
}

/* ───────── 원탁 ─────────
 * 나를 포함해 모두가 탁자에 둘러앉는다. 나는 아래쪽, 다음 차례부터 시계 방향(왼쪽 → 위 → 오른쪽).
 * 각도는 수학 기준(위 90°, 아래 -90°)이고, 시계 방향으로 갈수록 줄어든다. */
const seatAngle = (k, n) => -90 - (k * 360) / n;
let tableAngles = new Map();
let tablePos = [];
/** 각도 → 판 안 위치(0~1). 원 위의 점을 위아래·좌우 끝까지 늘려, 사람 수가 홀수여도 위쪽이 비지 않게 */
function seatSpots(angles) {
  const pts = angles.map((a) => [Math.cos((a * Math.PI) / 180), -Math.sin((a * Math.PI) / 180)]);
  const span = (i) => { const v = pts.map((q) => q[i]); const lo = Math.min(...v); const hi = Math.max(...v); return [lo, hi - lo || 1]; };
  const [x0, xw] = span(0);
  const [y0, yw] = span(1);
  return pts.map(([x, y]) => [(x - x0) / xw, (y - y0) / yw]);
}
/** 자리 카드가 차례에 커져도(1.2배) 판 밖으로 잘리지 않게, 실제 크기로 여백을 잡는다 */
const SEAT_GROW = 1.2;
/** 자리 하나가 차지하는 칸들 (자리 카드 + 장비 서랍). transform 을 뺀 실제 배치 크기 (차례에 커진 것은 제외) */
function seatRects(e) {
  const w = e.offsetWidth; const h = e.offsetHeight;
  const l = e.offsetLeft - w / 2; const t = e.offsetTop - h / 2;
  const out = [[l, t, l + w, t + h]];
  const g = e.querySelector('.gear');
  if (g && g.offsetWidth) out.push([l + g.offsetLeft, t + g.offsetTop, l + g.offsetLeft + g.offsetWidth, t + g.offsetTop + g.offsetHeight]);
  return out;
}
const rectHit = (a, b) => a[0] < b[2] - 2 && b[0] < a[2] - 2 && a[1] < b[3] - 2 && b[1] < a[3] - 2;
const seatsHit = (ra, rb) => ra.some((a) => rb.some((b) => rectHit(a, b)));
function seatsOverlap(list) {
  const rects = list.map(seatRects);
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) if (seatsHit(rects[i], rects[j])) return true;
  return false;
}
/** 장비 서랍을 좌우 중 이웃과 안 부딪히고 판 밖으로 안 나가는 쪽으로 연다 */
function flipDrawers(box, list) {
  const W = box.parentElement.clientWidth;
  const ox = box.offsetLeft;
  const bad = (e, i) => {
    const r = seatRects(e);
    const g = r[1];
    const cx = (r[0][0] + r[0][2]) / 2; // 차례에 커지면 중심에서 SEAT_GROW 배로 퍼진다
    if (g && (ox + cx + (g[0] - cx) * SEAT_GROW < 0 || ox + cx + (g[2] - cx) * SEAT_GROW > W)) return 2;
    return list.some((o, j) => j !== i && seatsHit(r, seatRects(o))) ? 1 : 0;
  };
  list.forEach((e, i) => {
    const g = e.querySelector('.gear');
    if (!g || !g.offsetWidth) return;
    const first = bad(e, i);
    if (!first) return;
    g.classList.toggle('left');
    if (bad(e, i) >= first) g.classList.toggle('left'); // 나아지지 않으면 원래대로
  });
}
/** 판이 좁아 자리가 겹치면 한 단계씩 작게 (tight → tighter) */
function fitSeats(box) {
  const list = [...box.querySelectorAll('.seat')];
  if (!list.length) return;
  const table = box.parentElement;
  table.classList.remove('tight', 'tighter');
  for (const lv of ['', 'tight', 'tighter']) {
    if (lv) table.classList.add(lv);
    placeSeats(box, list);
    flipDrawers(box, list);
    if (!seatsOverlap(list)) break;
  }
}
function placeSeats(box, list) {
  const h = Math.max(...list.map((e) => e.offsetHeight));
  const w = Math.max(...list.map((e) => e.offsetWidth));
  const nick = 18; // 자리 위 이름표
  const badge = w > 100 ? 16 : 12; // 왼쪽으로 튀어나온 무기 표시
  const half = (v) => Math.ceil((v / 2) * SEAT_GROW);
  const side = half(w) + badge + 2; // 좌우는 같은 여백 (판 가운데 정렬)
  box.style.inset = `${half(h) + nick + 2}px ${side}px ${half(h) + 14}px`;
}
function pileInfo() {
  const d = G.discard;
  const arr = Array.isArray(d);
  return {
    deck: G.deck ? G.deck.length : 0,
    disc: arr ? d.length : (d && d.length) || 0,
    top: arr ? (d.length ? d[d.length - 1].k : null) : (d && d.top) || null,
    list: arr ? d.map((c) => c.k) : (d && d.list) || [],
  };
}
/** 탁자 가운데: 덱(뒷면 더미)과 버린 카드 더미(맨 위 카드 앞면) */
function renderPiles(el) {
  let box = el.querySelector('.piles');
  if (!box) {
    box = document.createElement('div');
    box.className = 'piles';
    box.innerHTML = '<div class="pile deckpile" id="deckPile"><i></i><i></i><i></i><b></b><small>덱</small></div>'
      + '<div class="pile discpile" id="discPile"><div class="dtop"></div><b></b><small>버린 카드</small></div>';
    el.insertBefore(box, el.querySelector('.seats'));
  }
  const { deck, disc, top } = pileInfo();
  const dp = box.querySelector('.deckpile');
  dp.classList.toggle('empty', deck === 0);
  dp.style.setProperty('--h', Math.min(3, Math.ceil(deck / 15)));
  dp.querySelector('b').textContent = deck;
  const xp = box.querySelector('.discpile');
  xp.classList.toggle('empty', disc === 0);
  xp.querySelector('b').textContent = disc;
  const t = xp.querySelector('.dtop');
  if (t.dataset.k !== (top || '')) {
    t.dataset.k = top || '';
    t.className = `dtop${top ? ` ${cardCls(top)}` : ''}`;
    t.innerHTML = top ? cardFace(top) : '';
  }
}

/** 버린 카드 더미 보기: 최근에 버려진 순서 + 종류별 장수 (버린 카드는 모두 공개된 카드) */
function showDiscard() {
  const { deck, list } = pileInfo();
  const recent = list.slice(-8).reverse();
  const count = {};
  for (const k of list) count[k] = (count[k] || 0) + 1;
  const kinds = Object.keys(DECK_LIST).filter((k) => count[k])
    .sort((a, b) => count[b] - count[a] || Object.keys(DECK_LIST).indexOf(a) - Object.keys(DECK_LIST).indexOf(b));
  infoOpen(`<div class="dv">
    <h3>버린 카드 <small>${list.length}장 · 덱에 남은 카드 ${deck}장</small></h3>
    ${list.length ? `
    <div class="if-sec">최근에 버려진 카드</div>
    <div class="dv-recent">${recent.map((k, i) => `<div class="${cardCls(k)} dv-mini${i === 0 ? ' newest' : ''}" data-card="${k}">${cardFace(k)}</div>`).join('')}</div>
    <div class="if-sec">종류별 <small>(버린 더미 / 덱 전체)</small></div>
    <div class="dv-list">${kinds.map((k) => `<div class="dv-row t-${CARDS[k].type}" data-card="${k}">${icon(k)}<b>${CARDS[k].name}</b><span><em>${count[k]}</em> / ${DECK_LIST[k]}</span><i style="--w:${Math.round((count[k] / DECK_LIST[k]) * 100)}%"></i></div>`).join('')}</div>`
    : '<div class="if-none">아직 버려진 카드가 없습니다.</div>'}
  </div>`);
}

function renderTable(me, targets) {
  const el = $('#opponents');
  const all = [me, ...othersInOrderAll(me)];
  el.className = `table n${all.length}`;
  if (!el.querySelector('.felt')) {
    el.innerHTML = '<div class="felt"></div><svg class="tbl-svg" aria-hidden="true"></svg><div class="seats"></div>';
  }
  tableAngles = new Map(all.map((p, k) => [p.id, seatAngle(k, all.length)]));
  tablePos = seatSpots(all.map((p) => tableAngles.get(p.id)));
  const seats = el.querySelector('.seats');
  setHTMLKeepImgs(seats, all.map((p, k) => seatHTML(p, me, targets, tableAngles.get(p.id), tablePos[k])).join(''));
  applyPeek();
  fitSeats(seats);
  renderPiles(el);
  drawTableLines(el, all, me);
}

/** 차례인 사람 자리에서 사거리 안에 있는 사람에게 살짝 휜 화살표 */
function drawTableLines(el, all, me) {
  const svg = el.querySelector('.tbl-svg');
  const seats = el.querySelector('.seats');
  const W = el.clientWidth;
  const H = el.clientHeight;
  if (!W || !H) return;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const s = { x: seats.offsetLeft, y: seats.offsetTop, w: seats.offsetWidth, h: seats.offsetHeight };
  const at = (p) => {
    const [sx, sy] = tablePos[all.indexOf(p)] || [0.5, 0.5];
    return [s.x + s.w * sx, s.y + s.h * sy];
  };
  // 화살촉 모양 (내 차례면 더 진한 색)
  let out = '<defs>'
    + '<marker id="reachTip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0L10 5L0 10L3 5z"/></marker>'
    + '<marker id="reachTipMine" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0L10 5L0 10L3 5z"/></marker>'
    + '<marker id="reachTipPair" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0L10 5L0 10L3 5z"/></marker>'
    + '</defs>';
  // 탈취·교란 중이면 사거리 화살표 대신, 같은 모양의 화살표 하나만 (쓰는 사람 → 당하는 사람) 금빛으로 깜빡이며 보여 준다
  const pid = (v) => { const k = Object.keys(G.fx).find((id) => G.fx[id] === v); return k === undefined ? null : G.players[+k]; };
  const pf = pid('pk-from');
  const pt = pid('pk-to');
  const pairs = pf && pt ? [[pf, pt, 'pair']]
    : (() => {
      // 지금 차례인 사람의 사거리를 보여 준다 (내 차례면 진하게)
      const src = G.current && G.current.alive ? G.current : me;
      if (!src.alive || G.over) return [];
      return all.filter((p) => p !== src && p.alive && inRange(src, p)).map((p) => [src, p, src === me ? 'mine' : '']);
    })();
  {
    for (const [src, p, kind] of pairs) {
      const from = at(src);
      const mine = kind === 'mine';
      const to = at(p);
      const dx = to[0] - from[0];
      const dy = to[1] - from[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      // 자리 카드에 겹치지 않게 양 끝을 줄이고, 바깥쪽(대상이 있는 쪽)으로 살짝 휘게.
      // 한 점에서 부채꼴로 퍼지므로 모두 바깥으로 조금만 휘면 서로 꼬이지 않는다
      const k = kind === 'pair' ? 1.2 : 1; // 탈취·교란 중에는 두 자리가 커지므로 끝을 조금 더 띄운다
      const a = [from[0] + ux * 52 * k, from[1] + uy * 52 * k];
      const b = [to[0] - ux * 58 * k, to[1] - uy * 58 * k];
      const bend = Math.min(30, len * 0.1);
      const side = (dx >= 0 ? 1 : -1);
      const c = [(a[0] + b[0]) / 2 - uy * bend * side, (a[1] + b[1]) / 2 + ux * bend * side];
      const f = (v) => v.toFixed(1);
      const tip = kind === 'pair' ? 'reachTipPair' : mine ? 'reachTipMine' : 'reachTip';
      out += `<path class="reach-arrow${kind ? ` ${kind}` : ''}" marker-end="url(#${tip})" d="M${f(a[0])} ${f(a[1])} Q${f(c[0])} ${f(c[1])} ${f(b[0])} ${f(b[1])}"/>`;
    }
  }
  svg.innerHTML = out;
}

function meHTML(me) {
  const eq = Object.values(me.equip).filter(Boolean)
    .map((c) => `<span class="eqchip" data-info="${c.k}">${icon(c.k)}${CARDS[c.k].name}</span>`).join('');
  const cls = ['mebox', FACTION_CLASS[me.hero.faction]];
  if (G.current === me) cls.push('active');
  if (!me.alive) cls.push('dead');
  if (G.fx[me.id]) cls.push(G.fx[me.id]);
  return `<div class="${cls.join(' ')}">
    <div class="tok"><div class="por big" data-act="myskill">${portraitHTML(me.hero, me)}</div>${weaponBadge(me)}</div>
    <div class="info">
      <div class="nm"><b>${me.hero.name}</b><span class="skill" data-act="myskill">${me.hero.skill}</span>${roleBadge(me, true)}</div>
      <div class="hp">${hearts(me)}</div>
      <div class="meta">${eq || '<span class="muted">장비 없음</span>'}</div>
      <div class="meta muted">사거리 ${range(me)} · 베기 ${me.slashUsed}/${slashLimit(me) > 50 ? '∞' : slashLimit(me)} · 손패 한도 ${handLimit(me)}</div>
    </div>
  </div>`;
}

/** 카드 그림: 명대 판화(무비지·본초강목·삼국지통속연의)에서 먹선만 오려 낸 그림 — 출처는 CREDITS.md */
function icon(k) {
  return `<img class="gi pic" src="cardimg/${k}.jpg" alt="" draggable="false" data-keep="gi:${k}">`;
}
/** 카드 앞면 내용: 한자 낙관, 그림, 이름 띠, 짧은 설명 */
function cardFace(k) {
  const d = CARDS[k];
  return `<span class="cseal">${d.han}</span><div class="cart pic"><img class="ci" src="cardimg/${k}.jpg" alt="" draggable="false"></div><div class="cn">${d.name}</div><div class="cd">${d.short}</div>`;
}
const cardCls = (k) => `card t-${CARDS[k].type}`;

function cardHTML(c, opt = {}) {
  const cls = [cardCls(c.k)];
  if (opt.ok === true) cls.push('ok');
  if (opt.ok === false) cls.push('no');
  if (opt.sel || opt.pick) cls.push('sel');
  return `<div class="${cls.join(' ')}" data-cid="${c.id}">${cardFace(c.k)}</div>`;
}

function render() {
  if (!G || !IN_BROWSER) return;
  syncAllMingguang();
  if (isHostOnline()) markDirty();
  // 턴 종료를 묻는 사이 시간이 다 돼 차례가 넘어갔으면 물음 창을 닫는다
  if (!G.ui.awaiting && $('#modalSheet [data-opt="end"]')) closeModal();
  const me = meP();
  const cur = G.current;
  $('#turnInfo').textContent = G.over
    ? '게임 종료'
    : cur ? `${G.round}R · ${cur === me ? '나의 차례' : `${cur.hero.name}의 차례`}` : '';
  $('#deckInfo').textContent = `덱 ${G.deck.length}`;

  const opp = othersInOrderAll(me);
  let targets = null;
  if (G.ui.awaiting && G.ui.selected) {
    const t = targetsFor(me, G.ui.selected);
    if (t) targets = new Set(t.map((q) => q.id));
  }
  renderTable(me, targets);

  renderHand(me);

  renderLogBar();

  $('#endBtn').disabled = !G.ui.awaiting;
  $('#cancelBtn').hidden = true; // 취소는 고른 카드를 다시 누르거나 탁자 빈 곳을 눌러서 한다
  renderHint();

  // 중앙 무대의 체력·피격 표시 갱신
  if (G.spot) {
    for (const id of G.spot) {
      const side = document.querySelector(`#spot [data-spid="${id}"]`);
      if (!side) continue;
      const q = G.players[id];
      const hp = side.querySelector('.sp-hp');
      if (hp) hp.innerHTML = hearts(q);
      side.classList.toggle('hit', !!G.fx[id]);
      side.classList.toggle('dead', !q.alive);
    }
  }
  renderChatBadge();
}

function renderHint() {
  const me = meP();
  const cur = G.current;
  const peek = HAND.peek !== null && me.hand.find((c) => c.id === HAND.peek);
  let hint;
  if (G.over) hint = '';
  else if (peek) hint = `<b>${CARDS[peek.k].name}</b> ${CARDS[peek.k].desc}`;
  else if (!me.alive) hint = '관전 중…';
  else if (!G.ui.awaiting) hint = cur && cur !== me ? `${cur.hero.name}이(가) 행동 중…` : '';
  else if (G.ui.selected) {
    const d = CARDS[G.ui.selected.k];
    hint = `<b>${d.name}</b> ${d.desc}`;
  } else hint = '';
  $('#hint').innerHTML = hint;
}

/* ───────── 손패: 부채꼴 배치 · 훑어보기 · 끌어서 쓰기 ───────── */

const handEls = new Map(); // 카드 id → 요소 (다시 그려도 같은 요소를 써서 부드럽게 움직이게)
const HAND = { drag: null, peek: null, press: null, lay: null, peekTimer: 0 };

function handCardRect(c) {
  const el = handEls.get(c.id);
  return el && el.isConnected ? el.getBoundingClientRect() : null;
}

function renderHand(me) {
  const hand = $('#hand');
  const ids = new Set(me.hand.map((c) => c.id));
  for (const [id, el] of handEls) {
    if (!ids.has(id)) {
      // 버리기·빼앗기 연출이 이 자리에서 시작할 수 있게 기억해 둔다
      if (el.isConnected) lastRects.set(id, el.getBoundingClientRect());
      if (lastRects.size > 40) lastRects.delete(lastRects.keys().next().value);
      el.remove();
      handEls.delete(id);
    }
  }
  const empty = hand.querySelector('.empty');
  if (!me.hand.length && !empty) hand.insertAdjacentHTML('beforeend', '<div class="empty">손패 없음</div>');
  if (me.hand.length && empty) empty.remove();
  if (HAND.peek !== null && !ids.has(HAND.peek)) HAND.peek = null;

  const fresh = [];
  for (const c of me.hand) {
    let el = handEls.get(c.id);
    if (!el) {
      el = document.createElement('div');
      el.dataset.cid = c.id;
      el.innerHTML = cardFace(c.k);
      hand.appendChild(el);
      handEls.set(c.id, el);
      fresh.push(el);
    }
    const cls = [cardCls(c.k)];
    if (G.ui.awaiting) cls.push(canPlay(me, c) ? 'ok' : 'no');
    if (G.ui.selected === c) cls.push('sel');
    if (HAND.peek === c.id) cls.push('peek');
    if (HAND.drag && HAND.drag.id === c.id && !HAND.drag.aim) cls.push('drag');
    el.className = cls.join(' ');
  }
  layoutHand(me, fresh);
}

function layoutHand(me, fresh = []) {
  const hand = $('#hand');
  const n = me.hand.length;
  if (!n) { HAND.lay = null; return; }
  const W = hand.clientWidth;
  const cw = handEls.get(me.hand[0].id).offsetWidth || 74;
  const step = n > 1 ? Math.min(cw * 0.88, (W - cw - 24) / (n - 1)) : 0;
  const x0 = (W - (step * (n - 1) + cw)) / 2;
  const ang = Math.min(4, 20 / n);
  const half = (n - 1) / 2 || 1;
  HAND.lay = { x0, step, cw, n };

  // 새로 들어온 카드는 덱(오른쪽 위)에서 날아와 자리를 잡는다
  if (fresh.length) {
    const hr = hand.getBoundingClientRect();
    const dr = ($('#deckPile') || $('#deckInfo')).getBoundingClientRect();
    for (const el of fresh) {
      el.style.transition = 'none';
      el.style.transform = `translate(${dr.left - hr.left}px, ${dr.top - hr.top}px) rotate(40deg) scale(.3)`;
      el.style.opacity = '0';
    }
    void hand.offsetWidth;
  }
  me.hand.forEach((c, i) => {
    const el = handEls.get(c.id);
    const off = i - (n - 1) / 2;
    const x = x0 + i * step;
    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--y', `${(off / half) ** 2 * Math.min(14, n * 2)}px`);
    el.style.setProperty('--r', `${off * ang}deg`);
    // 크게 볼 때 화면 밖으로 나가지 않게
    el.style.setProperty('--px', `${Math.max(cw * 0.25, Math.min(W - cw * 1.25, x))}px`);
    el.style.zIndex = i + 1;
  });
  fresh.forEach((el, j) => {
    el.style.transition = '';
    el.style.transitionDelay = `${j * 110}ms`;
    el.style.transform = '';
    el.style.opacity = '';
    setTimeout(() => { el.style.transitionDelay = ''; }, 450 + j * 110);
  });
}

function handIndexAt(clientX) {
  const L = HAND.lay;
  if (!L) return -1;
  const x = clientX - $('#hand').getBoundingClientRect().left - L.x0;
  if (x < -12 || x > L.step * (L.n - 1) + L.cw + 12) return -1;
  // 겹친 부분은 위에 놓인(오른쪽) 카드가 우선
  const i = L.step > 0 ? Math.floor(x / L.step) : 0;
  return Math.max(0, Math.min(L.n - 1, i));
}

function setPeek(id) {
  if (HAND.peek === id) return;
  HAND.peek = id;
  for (const [cid, el] of handEls) el.classList.toggle('peek', cid === id);
  if (id !== null) sfx('click');
  if (G) renderHint();
}

function bindHand() {
  const hand = $('#hand');
  const meCard = (i) => (G && i >= 0 ? meP().hand[i] : null);

  hand.addEventListener('pointerdown', (e) => {
    if (!G || (e.button !== undefined && e.button > 0)) return;
    const c = meCard(handIndexAt(e.clientX));
    if (!c) return;
    HAND.press = { id: c.id, x: e.clientX, y: e.clientY, moved: false };
    try { hand.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    clearTimeout(HAND.peekTimer);
    if (e.pointerType === 'mouse') setPeek(c.id);
    else HAND.peekTimer = setTimeout(() => { if (HAND.press && !HAND.drag) setPeek(HAND.press.id); }, 160);
  });

  hand.addEventListener('pointermove', (e) => {
    if (!G) return;
    const P = HAND.press;
    if (!P) {
      // 마우스는 올려만 둬도 크게 보여 준다
      if (e.pointerType === 'mouse') {
        const c = meCard(handIndexAt(e.clientX));
        setPeek(c ? c.id : null);
      }
      return;
    }
    if (HAND.drag) { moveDrag(e); return; }
    const dx = e.clientX - P.x, dy = e.clientY - P.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) P.moved = true;
    // 위로 끌어올리면 쓰기
    if (dy < -28 && -dy > Math.abs(dx) * 0.8 && G.ui.awaiting) {
      startDrag(P.id, e);
      return;
    }
    // 옆으로 훑으면 손가락 아래 카드를 크게 보여 줌
    if (P.moved) {
      clearTimeout(HAND.peekTimer);
      const c = meCard(handIndexAt(e.clientX));
      if (c) { P.id = c.id; setPeek(c.id); }
    }
  });

  const end = (e, cancelled) => {
    clearTimeout(HAND.peekTimer);
    const P = HAND.press;
    HAND.press = null;
    if (HAND.drag) { endDrag(e, cancelled); return; }
    if (e.pointerType !== 'mouse') setPeek(null);
    if (G && P && !P.moved && !cancelled) onCardTap(P.id);
  };
  hand.addEventListener('pointerup', (e) => end(e, false));
  hand.addEventListener('pointercancel', (e) => end(e, true));
  hand.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !HAND.press) setPeek(null); });
  addEventListener('resize', () => { if (G) { layoutHand(meP()); render(); } });
}

function startDrag(id, e) {
  const me = meP();
  const c = me.hand.find((x) => x.id === id);
  if (!c) return;
  const why = whyNot(me, c);
  if (why) {
    toast(why);
    sfx('error');
    HAND.press = null;
    setPeek(null);
    return;
  }
  HAND.drag = { id, card: c, el: handEls.get(id), target: null, aim: !!targetsFor(me, c), lx: e.clientX };
  HAND.peek = null;
  G.ui.selected = c;
  sfx('card');
  render();
  moveDrag(e);
}

function moveDrag(e) {
  const D = HAND.drag;
  const hr = $('#hand').getBoundingClientRect();
  const L = HAND.lay;
  if (D.aim) {
    // 대상이 필요한 카드: 카드는 들린 채로 두고 화살표로 겨눈다
    const r = D.el.getBoundingClientRect();
    let over = null;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const seat = under && under.closest('.seat[data-pid]');
    if (seat) {
      const q = G.players[+seat.dataset.pid];
      if (targetsFor(meP(), D.card).includes(q)) over = q;
    }
    if (over !== D.target) {
      D.target = over;
      document.querySelectorAll('.seat.drop').forEach((x) => x.classList.remove('drop'));
      if (over) { seatBase(over).classList.add('drop'); sfx('click'); }
    }
    showAim(r.left + r.width / 2, r.top + 8, e.clientX, e.clientY, !!over);
    return;
  }
  // 대상이 없는 카드: 카드가 손가락을 따라온다 (손가락 위쪽에 떠서 가리지 않게)
  const tilt = Math.max(-14, Math.min(14, (e.clientX - D.lx) * 1.2));
  D.lx = e.clientX;
  const x = e.clientX - hr.left - L.cw / 2;
  const y = e.clientY - hr.top - D.el.offsetHeight - 10;
  D.el.style.transform = `translate(${x}px, ${y}px) rotate(${tilt}deg) scale(1.05)`;
  D.release = e.clientY < hr.top - 10;
  D.el.classList.toggle('armed', D.release);
}

function endDrag(e, cancelled) {
  const D = HAND.drag;
  HAND.drag = null;
  hideAim();
  document.querySelectorAll('.seat.drop').forEach((x) => x.classList.remove('drop'));
  D.el.style.transform = '';
  D.el.classList.remove('armed');
  const ready = !cancelled && G && G.ui.awaiting && G.ui.selected === D.card;
  if (ready && D.aim && D.target) {
    submitAction({ type: 'play', card: D.card, target: D.target });
    return;
  }
  if (ready && !D.aim && D.release) {
    submitAction({ type: 'play', card: D.card });
    return;
  }
  // 놓을 곳이 아니면 제자리로. 대상 카드는 선택된 채로 남겨 대상을 탭할 수 있게 한다
  if (!D.aim && G) G.ui.selected = null;
  if (G) render();
}

function showAim(x1, y1, x2, y2, lock) {
  const svg = $('#aim');
  if (!svg) return;
  svg.removeAttribute('hidden'); // SVG 요소에는 .hidden 속성이 없다
  svg.classList.toggle('lock', lock);
  const mx = (x1 + x2) / 2;
  const my = Math.min(y1, y2) - Math.min(70, Math.abs(x2 - x1) * 0.3) - 16;
  svg.querySelector('#aimPath').setAttribute('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
  const ring = svg.querySelector('#aimRing');
  ring.setAttribute('cx', x2);
  ring.setAttribute('cy', y2);
}
function hideAim() {
  if (!IN_BROWSER) return;
  const svg = $('#aim');
  if (svg) svg.setAttribute('hidden', '');
}

function othersInOrderAll(me) {
  const n = G.players.length;
  const i = G.players.indexOf(me);
  const res = [];
  for (let k = 1; k < n; k++) res.push(G.players[(i + k) % n]);
  return res;
}

/* ───────── 대화창 화면 ───────── */

function chatIsOpen() {
  if (!IN_BROWSER) return false;
  const p = $('#chatPanel');
  return p && !p.hidden;
}

function renderChat() {
  if (!IN_BROWSER || !G) return;
  const list = $('#chatList');
  if (!list) return;
  list.innerHTML = G.chat.length
    ? G.chat.map((m) => {
      const p = G.players[m.id];
      const who = p.nick && p.ctrl !== 'ai' ? `${dispName(p)} · ${p.nick}` : dispName(p);
      return `<div class="cm${p.isHuman ? ' me' : ''}"><span class="who ${FACTION_CLASS[p.hero.faction]}"${nickStyle(nickColor(p, p.isHuman))}>${esc(who)}</span><span class="tx">${linkCards(esc(m.text))}</span></div>`;
    }).join('')
    : '<div class="cm sys">장수들과 이야기를 나눠보세요. 말투에 따라 반응이 달라집니다.</div>';
  list.scrollTop = list.scrollHeight;
  renderChatBadge();
}

function renderChatBadge() {
  if (!IN_BROWSER) return;
  const b = $('#chatBtn');
  if (!b) return;
  const n = G ? G.unread : 0;
  b.dataset.badge = n > 0 ? (n > 9 ? '9+' : String(n)) : '';
}

function toggleChat(open) {
  const panel = $('#chatPanel');
  const want = open ?? panel.hidden;
  panel.hidden = !want;
  if (want && G) {
    G.unread = 0;
    renderChat();
  }
  renderChatBadge();
}

/* ───────── 모달·토스트 ───────── */

let modalHandler = null;
function openModal(html, kind = '') {
  const sheet = $('#modalSheet');
  sheet.innerHTML = html;
  sheet.className = kind;
  titleBg(kind === 'title');
  $('#modal').hidden = false;
}
/** 시작 화면 뒤에 장수 그림을 세로 띠로 깔아 둔다 (다른 창에서는 치운다) */
function titleBg(on) {
  const m = $('#modal');
  let bg = $('#titleBg');
  if (!on) { if (bg) bg.remove(); m.classList.remove('titled'); return; }
  if (bg) return;
  bg = document.createElement('div');
  bg.id = 'titleBg';
  bg.setAttribute('aria-hidden', 'true');
  bg.innerHTML = shuffle(HEROES.slice()).slice(0, 5)
    .map((h, i) => `<div class="tb" style="--d:${i}"><img src="art/${h.id}.jpg" alt="" onerror="this.src='${porSrc(h, 'normal')}'"></div>`).join('');
  m.prepend(bg);
  m.classList.add('titled');
}
function closeModal() {
  $('#modal').hidden = true;
  modalHandler = null;
}
function setModalHandler(fn) { modalHandler = fn; }

let toastTimer = null;
function toast(msg) {
  if (!IN_BROWSER) return;
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ───────── 시작·종료·메뉴 ───────── */

const RULES_HTML = `
  <h2>규칙</h2>
  <div class="rules">
    <p><b>정체</b> · 군주(공개), 호위장, 반군, 야심가가 숨겨진 채로 싸웁니다.</p>
    <ul>
      <li><b>군주·호위장</b>: 반군과 야심가를 모두 쓰러뜨리면 승리</li>
      <li><b>반군</b>: 군주를 쓰러뜨리면 승리</li>
      <li><b>야심가</b>: 혼자 살아남으면 승리</li>
    </ul>
    <p><b>내 차례</b> · 카드 2장을 뽑고, 원하는 만큼 카드를 쓴 뒤 턴을 끝냅니다. 손패는 체력만큼만 남길 수 있습니다.</p>
    <p><b>제한 시간</b> · 설정한 시간이 지나면 턴이 자동으로 끝납니다. 마지막 15초에는 심지가 타들어 갑니다.</p>
    <p><b>거리</b> · 살아 있는 사람끼리 자리 기준 가까운 방향으로 셉니다. 베기는 <b>사거리</b>(기본 1, 무기로 증가) 안에만 쓸 수 있습니다.</p>
    <p><b>보상과 벌</b> · 반군을 쓰러뜨리면 카드 3장. 군주가 호위장을 쓰러뜨리면 모든 카드를 잃습니다.</p>
    <h3>카드</h3>
    <ul class="cardlist">${Object.entries(DECK_LIST).map(([k, n]) => `<li><span class="li-ic t-${CARDS[k].type}">${icon(k)}</span><b>${CARDS[k].name}</b> ×${n} — ${CARDS[k].desc}</li>`).join('')}</ul>
    <h3>장수</h3>
    <ul class="cardlist">${HEROES.map((h) => `<li><b>${h.name}</b> (${h.faction}, 체력 ${h.hp}) <i>${h.skill}</i> — ${h.desc} <i>유언 [${h.last}]</i> ${h.lastDesc}</li>`).join('')}</ul>
    <h3>출처</h3>
    <p class="muted">장수 초상·카드 그림·전장 배경: Animagine XL 4.0 으로 직접 만든 그림 (CreativeML Open RAIL++-M) ·
    효과음: Stable Audio Open 1.0 으로 직접 만든 소리 (Powered by Stability AI) · 배경 음악: silvermansound.com (CC BY 4.0) · 온라인 연결: PeerJS (MIT). 자세한 목록은 CREDITS.md</p>
  </div>
  <button class="primary big" data-act="close">닫기</button>`;

function showRules(back) {
  openModal(RULES_HTML);
  setModalHandler((e) => {
    if (e.target.closest('[data-act="close"]')) {
      if (back) back(); else closeModal();
    }
  });
}

let chosenCount = 5;
const NICK_MAX = 8;
/** 이름 글씨 색 (테두리는 남 빨강·나 초록 그대로). 흰색은 AI 몫이라 뺀다 */
const NICK_COLORS = ['#ffe14d', '#8fd8ff', '#ffb0d6', '#cdb4ff', '#c9f27a', '#ffbe73', '#8ff0e0', '#ffcfb0'];
function myColor() {
  if (!NICK_COLORS.includes(settings.ncolor)) { settings.ncolor = NICK_COLORS[rand(NICK_COLORS.length)]; saveSettings(); }
  return settings.ncolor;
}
const okColor = (c) => (NICK_COLORS.includes(c) ? c : '');
/** 방에서 겹치지 않게: 원하는 색을 이미 누가 쓰면 남은 색 중 하나 */
function freeColor(want, seats) {
  const used = new Set(seats.map((x) => x.color));
  if (okColor(want) && !used.has(want)) return want;
  const free = NICK_COLORS.filter((c) => !used.has(c));
  return free.length ? free[rand(free.length)] : (okColor(want) || NICK_COLORS[0]);
}
const nickColor = (p, mine) => okColor(p.color) || (mine && p.ctrl !== 'ai' && p.ctrl !== 'remote' ? myColor() : '');
const nickStyle = (c) => (c ? ` style="color:${c}"` : '');
function myNick() {
  if (!settings.nick) { settings.nick = `장수${10 + rand(90)}`; saveSettings(); }
  return settings.nick;
}
// 이 창(탭)을 구분하는 번호. 끊겼다 다시 들어올 때 원래 자리를 찾는 데 쓴다
let cidCache = '';
function myCid() {
  if (cidCache) return cidCache;
  try { cidCache = sessionStorage.getItem('cheonha-cid') || ''; } catch (e) { /* 무시 */ }
  if (!cidCache) {
    cidCache = Math.random().toString(36).slice(2, 10);
    try { sessionStorage.setItem('cheonha-cid', cidCache); } catch (e) { /* 무시 */ }
  }
  return cidCache;
}
function readNick() {
  const el = $('#nickInput');
  const v = el ? el.value.trim().slice(0, NICK_MAX) : '';
  if (v) { settings.nick = v; saveSettings(); }
  return myNick();
}

function showStart() {
  applyField(null);
  timerReset();
  openModal(`
    <div class="title-screen">
      <div class="logo">天下爭覇</div>
      <h1>천하쟁패</h1>
      <div class="label">혼자 하기 (나 + AI)</div>
      <div class="seg">${[4, 5, 6, 7].map((n) => `<button data-n="${n}" class="${n === chosenCount ? 'on' : ''}">${n}명</button>`).join('')}</div>
      <div class="label sm">연출 속도</div>
      ${speedSeg()}
      <button class="primary big" data-act="start">출전</button>
      <div class="label">친구와 함께</div>
      <label class="nickrow"><span>이름</span><input id="nickInput" maxlength="${NICK_MAX}" value="${esc(myNick())}" autocomplete="off" enterkeyhint="done" style="color:${myColor()}"></label>
      <div class="colorrow"><span>색</span>${NICK_COLORS.map((c) => `<button data-ncolor="${c}" class="${c === myColor() ? 'on' : ''}" style="background:${c}" aria-label="이름 색"></button>`).join('')}</div>
      <div class="btns">
        <button data-act="host">방 만들기</button>
        <button data-act="join">방 참가</button>
      </div>
      <button class="ghost" data-act="rules">규칙 보기</button>
      <p class="ver">천하쟁패 ${APP_VERSION}</p>
    </div>`, 'title');
  setModalHandler((e) => {
    const n = e.target.closest('[data-n]');
    if (n) { chosenCount = +n.dataset.n; sfx('select'); readNick(); showStart(); return; }
    const nc = e.target.closest('[data-ncolor]');
    if (nc) { settings.ncolor = nc.dataset.ncolor; saveSettings(); sfx('select'); readNick(); showStart(); return; }
    const sp = e.target.closest('[data-spd]');
    if (sp) { settings.speed = sp.dataset.spd; saveSettings(); applySpeed(); sfx('select'); readNick(); showStart(); return; }
    if (e.target.closest('[data-act="rules"]')) { readNick(); showRules(showStart); return; }
    if (e.target.closest('[data-act="start"]')) { readNick(); sfx('select'); setupGame(chosenCount); return; }
    if (e.target.closest('[data-act="host"]')) { readNick(); sfx('select'); createRoom(); return; }
    if (e.target.closest('[data-act="join"]')) { readNick(); sfx('select'); showJoin(''); }
  });
}

/** 장수 고르기. 시간이 지나면 셋 중 하나를 무작위로 */
function pickHero(role, options, sec = 0) {
  return new Promise((res) => {
    const finish = (id) => {
      timerStop('prompt');
      closeModal();
      PROMPT.cancel = null;
      res(id);
    };
    PROMPT.cancel = () => finish(options[rand(options.length)].id);
    timerStart('prompt', sec, () => finish(options[rand(options.length)].id));
    openModal(`
      <h2>당신의 정체</h2>
      <div class="myrole"><span class="role r-${role} lg">${ROLES[role].name}</span></div>
      <p class="sub">${ROLES[role].goal}</p>
      <div class="label">장수를 고르세요</div>
      ${sec ? ptimerHTML() : ''}
      <div class="heroes">${options.map((h) => `
        <button class="hero ${FACTION_CLASS[h.faction]}" data-hero="${h.id}">
          <span class="por">${portraitHTML(h)}</span>
          <span class="hi"><b>${h.name}</b> <small>${h.faction} · 체력 ${h.hp}${role === 'lord' ? '+1' : ''}</small>
          <span class="hs"><i>${h.skill}</i> ${h.desc}</span>
          <span class="hs last"><i>유언 · ${h.last}</i> ${h.lastDesc}</span></span>
        </button>`).join('')}</div>`);
    setModalHandler((e) => {
      const b = e.target.closest('[data-hero]');
      if (b) { sfx('select'); finish(b.dataset.hero); }
    });
  });
}

async function setupGame(count) {
  const roles = shuffle(ROLE_SETS[count].slice());
  const pool = shuffle(HEROES.slice());
  const options = pool.slice(0, 3);
  const id = await pickHero(roles[0], options);
  const hero = HEROES.find((h) => h.id === id);
  startGame(roles, hero, pool.filter((h) => h !== hero));
}

function makePlayer(id, role, hero, extra) {
  const maxHp = hero.hp + (role === 'lord' ? 1 : 0);
  return Object.assign({
    id, isHuman: false, ctrl: 'ai', nick: '', hero, role, hp: maxHp, maxHp, alive: true, revealed: false,
    hand: [], equip: { weapon: null, armor: null, horse: null, scout: null, farm: null },
    slashUsed: 0, extraSlash: 0, rage: 0,
  }, extra);
}

/** 혼자 하기: 0번 자리가 나 */
function startGame(roles, myHero, pool) {
  beginGame(roles.map((role, i) => makePlayer(i, role, i === 0 ? myHero : pool.pop(),
    i === 0 ? { isHuman: true, ctrl: 'local' } : {})));
}

function beginGame(players) {
  gameToken++;
  if (actionResolver) actionResolver = null;
  dropAsks();
  timerReset();
  const token = gameToken;
  G = {
    gid: `${Date.now().toString(36)}${rand(1e6).toString(36)}`,
    players, deck: buildDeck(), discard: [], round: 0, current: null, over: false,
    sus: Object.fromEntries(players.map((p) => [p.id, 0])),
    log: [], fx: {}, spot: null, ui: { awaiting: false, selected: null },
    chat: [], unread: 0, turnExpired: false,
    field: FIELDS[rand(FIELDS.length)].id,
  };
  resetBoard();
  applyField(G.field);
  MOOD.clear();
  preloadMoods(players);
  for (const p of players) draw(p, 4);
  log(`게임 시작! 군주는 ${nm(lordOf())}입니다.`, 'sys');
  render();
  renderChat();
  fxE('turn', `${FIELDS.find((f) => f.id === G.field).name} 출전`, `군주 ${lordOf().hero.name}`);
  sleep(1100).then(() => gameLoop(token), () => {});
}

/** 이전 판의 손패·화살표·중앙 무대를 치운다 */
function resetBoard() {
  infoClose();
  pickCloseLocal();
  for (const el of handEls.values()) el.remove();
  handEls.clear();
  lastRects.clear();
  Object.assign(HAND, { drag: null, peek: null, press: null });
  if (!IN_BROWSER) return;
  hideAim();
  $('#spot').className = 'hide';
  closeModal();
}

function showGameOver(winner) {
  const me = meP();
  const titles = { lord: '군주 세력 승리', rebel: '반군 승리', schemer: '야심가 승리', draw: '무승부 (60라운드 초과)' };
  let won = false;
  if (winner === 'schemer') won = me.role === 'schemer';
  else if (winner !== 'draw') won = TEAM[me.role] === winner;
  fx('victory', won);
  sfx(won ? 'victory' : 'defeat');
  const online = NETW()?.role;
  const again = online === 'host' ? '<button class="primary big" data-act="lobby">방으로 돌아가기</button>'
    : online === 'guest' ? '<p class="sub small">방장이 방으로 돌아가면 함께 이동합니다.</p>'
      : '<button class="primary big" data-act="again">다시 하기</button>';
  openModal(`
    <div class="result ${won ? 'win' : 'lose'}">${winner === 'draw' ? '무승부' : won ? '승리' : '패배'}</div>
    <p class="sub">${titles[winner]}</p>
    <ul class="final">${G.players.map((p) => `
      <li class="${p.alive ? '' : 'deadrow'}"><span class="por sm">${portraitHTML(p.hero, p)}</span>
      <b>${dispName(p)}</b>${p.nick && p.ctrl !== 'ai' ? ` <small class="muted">${esc(p.nick)}</small>` : ''}
      <span class="role r-${p.role}">${ROLES[p.role].name}</span> ${p.alive ? '' : '<span class="deadmark">亡</span>'}</li>`).join('')}</ul>
    ${again}
    <button class="ghost" data-act="close">판 보기</button>`);
  setModalHandler((e) => {
    if (e.target.closest('[data-act="again"]')) showStart();
    if (e.target.closest('[data-act="lobby"]')) backToLobby();
    if (e.target.closest('[data-act="close"]')) closeModal();
  });
}

function showLog() {
  timerPause();
  openModal(`
    <h2>전투 기록</h2>
    <div class="fulllog">${G.log.slice().reverse().map(logLine).join('')}</div>
    <button class="primary big" data-act="close">닫기</button>`);
  setModalHandler((e) => {
    if (e.target.closest('[data-act="close"]')) { closeModal(); timerResume(); }
  });
}

const TIMER_OPTIONS = [0, 30, 45, 60];

function showMenu() {
  timerPause();
  const online = NETW()?.role;
  const tl = settings.timer ? `${settings.timer}초` : online ? '끄기 (온라인은 60초)' : '끄기';
  const hostish = online !== 'guest';
  openModal(`
    <h2>메뉴</h2>
    <div class="settings">
      <button data-set="sound"><span>소리 (전체)</span><b>${settings.sound ? '켜짐' : '꺼짐'}</b></button>
      <button data-set="music"><span>배경 음악</span><b>${settings.music ? '켜짐' : '꺼짐'}</b></button>
      ${hostish ? `<button data-set="timer"><span>턴 제한 시간</span><b>${tl}</b></button>
      <button data-set="speed"><span>연출 속도</span><b>${speedOf(settings.speed).name}</b></button>` : ''}
    </div>
    ${hostish ? `<p class="sub small">턴 제한 시간은 다음 차례부터 적용됩니다.${online ? ' 방장의 설정이 모두에게 적용됩니다.' : ''}</p>` : '<p class="sub small">제한 시간과 연출 속도는 방장이 정합니다.</p>'}
    <div class="btns col">
      <button data-act="rules">규칙 보기</button>
      ${online === 'host' ? '<button data-act="lobby">게임 끝내고 방으로</button>'
        : online === 'guest' ? '<button data-act="leave">방 나가기</button>'
          : '<button data-act="new">새 게임</button>'}
      <button class="primary" data-act="close">계속하기</button>
    </div>`);
  setModalHandler((e) => {
    const s = e.target.closest('[data-set]');
    if (s) {
      const k = s.dataset.set;
      if (k === 'sound') { settings.sound = !settings.sound; applySound(); }
      if (k === 'music') { settings.music = !settings.music; applySound(); }
      if (k === 'timer') settings.timer = TIMER_OPTIONS[(TIMER_OPTIONS.indexOf(settings.timer) + 1) % TIMER_OPTIONS.length];
      if (k === 'speed') { const i = SPEEDS.findIndex((x) => x.id === settings.speed); settings.speed = SPEEDS[(i + 1) % SPEEDS.length].id; applySpeed(); }
      saveSettings();
      sfx('select');
      showMenu();
      return;
    }
    if (e.target.closest('[data-act="rules"]')) showRules(showMenu);
    if (e.target.closest('[data-act="new"]')) showStart();
    if (e.target.closest('[data-act="lobby"]')) backToLobby();
    if (e.target.closest('[data-act="leave"]')) leaveRoom();
    if (e.target.closest('[data-act="close"]')) { closeModal(); timerResume(); }
  });
}

/* ───────── 온라인 방 ─────────
 * 방장: ROOM 에 자리 목록을 들고 있다가 바뀔 때마다 모두에게 보낸다.
 * 참가자: 방장이 보낸 자리 목록(LOBBY)을 그리고, 준비완료·나가기만 보낸다. */

const MAX_SEATS = 7;
let ROOM = null;   // 방장: { code, seats: [{ id, kind: 'host'|'guest'|'ai', nick, ready, cid }], phase, banned }
let LOBBY = null;  // 참가자: 방장이 보낸 방 정보
let pickToken = 0;
let aiSeq = 0;
let netAttempt = null; // 'host' | 'join' | 'rejoin' — 실패했을 때 돌아갈 화면
let lastCode = '';

/** 혼자 하던 판이 있으면 멈추고 치운다 */
function endLocalGame() {
  gameToken++;
  actionResolver = null;
  timerReset();
  if (G) { spotCloseLocal(); G = null; }
  resetBoard();
}

function showWaiting(msg, cancel) {
  openModal(`
    <div class="waiting">
      <div class="spinner"></div>
      <p>${msg}</p>
      ${cancel ? `<button class="ghost" data-act="cancel">${cancel}</button>` : ''}
    </div>`);
  setModalHandler((e) => {
    if (e.target.closest('[data-act="cancel"]')) leaveRoom();
  });
}

function netReady() {
  if (NETW() && NETW().available()) return true;
  toast('온라인 모듈을 불러오지 못했습니다. 인터넷 연결을 확인하세요.');
  return false;
}

function createRoom() {
  if (!netReady()) return;
  endLocalGame();
  netAttempt = 'host';
  showWaiting('방을 만드는 중…', '취소');
  globalThis.NET.host();
}

function showJoin(code, err) {
  openModal(`
    <h2>방 참가</h2>
    <p class="sub">방장에게 받은 4자리 코드를 넣으세요.</p>
    <input id="codeInput" class="codein" maxlength="4" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCD">
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <button class="primary big" data-act="go">참가</button>
    <button class="ghost" data-act="back">뒤로</button>`);
  const input = $('#codeInput');
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const go = () => {
    const c = input.value.trim().toUpperCase();
    if (c.length !== 4) { toast('코드는 4자리입니다'); return; }
    if (!netReady()) return;
    sfx('select');
    endLocalGame();
    netAttempt = 'join';
    lastCode = c;
    showWaiting(`방 ${c}에 들어가는 중…`, '취소');
    globalThis.NET.join(c, { nick: myNick(), cid: myCid(), ver: APP_VERSION, color: myColor() });
  };
  setModalHandler((e) => {
    if (e.target.closest('[data-act="go"]')) go();
    if (e.target.closest('[data-act="back"]')) showStart();
  });
}

/* 방장 ─────────────────────────── */

function lobbyView(forId) {
  return {
    t: 'lobby', code: ROOM.code, phase: ROOM.phase, you: forId,
    seats: ROOM.seats.map((s) => ({ id: s.id, kind: s.kind, nick: s.nick, ready: s.ready, color: s.color || '' })),
  };
}
function broadcastLobby() {
  if (!ROOM) return;
  for (const s of ROOM.seats) if (s.kind === 'guest') globalThis.NET.send(s.id, lobbyView(s.id));
  if (ROOM.phase === 'lobby' && !G) showLobby();
}

function hostOnJoin(peer, meta) {
  const N = globalThis.NET;
  const nick = String(meta.nick || '손님').trim().slice(0, NICK_MAX) || '손님';
  const cid = String(meta.cid || '');
  const deny = (why) => { N.send(peer, { t: 'deny', why }); N.drop(peer); };
  if (!ROOM) { deny('방이 없습니다'); return; }
  if (meta.ver !== APP_VERSION) {
    deny(`방장과 게임 버전이 다릅니다 (방장 ${APP_VERSION} · 나 ${String(meta.ver || '예전 버전').slice(0, 12)}). 앱을 완전히 닫았다가 다시 열어 업데이트한 뒤 들어오세요.`);
    return;
  }
  if (cid && ROOM.banned.has(cid)) { deny('이 방에서 강퇴당했습니다'); return; }
  if (ROOM.phase !== 'lobby') {
    // 게임 중에 끊겼던 사람이 돌아오면 원래 자리로
    const p = G && !G.over && cid && G.players.find((x) => x.cid === cid && x.ctrl !== 'local');
    if (!p) { deny('이미 게임이 진행 중입니다'); return; }
    if (p.peer && p.peer !== peer) { N.drop(p.peer); dropAsks(p.peer); }
    p.peer = peer;
    p.ctrl = 'remote';
    ROOM.seats = ROOM.seats.filter((s) => !(s.kind === 'guest' && s.cid === cid));
    ROOM.seats.push({ id: peer, kind: 'guest', nick: p.nick, ready: true, cid, color: p.color });
    log(`${nm(p)} (${p.nick}) 다시 연결됨`, 'sys');
    N.send(peer, lobbyView(peer));
    render();
    return;
  }
  if (ROOM.seats.length >= MAX_SEATS) { deny('방이 꽉 찼습니다 (최대 7명)'); return; }
  // 같은 기기가 다시 들어오면 예전 자리를 치운다
  const old = cid && ROOM.seats.find((s) => s.kind === 'guest' && s.cid === cid);
  if (old) { ROOM.seats.splice(ROOM.seats.indexOf(old), 1); N.drop(old.id); }
  ROOM.seats.push({ id: peer, kind: 'guest', nick, ready: false, cid, color: freeColor(meta.color, ROOM.seats) });
  sfx('open');
  broadcastLobby();
}

function hostOnLeave(peer) {
  if (!ROOM) return;
  const seat = ROOM.seats.find((s) => s.id === peer);
  ROOM.seats = ROOM.seats.filter((s) => s.id !== peer);
  dropAsks(peer);
  const p = G && G.players.find((x) => x.peer === peer);
  if (p && !G.over) {
    p.ctrl = 'ai';
    p.peer = null;
    log(`${nm(p)} (${p.nick})의 연결이 끊겨 AI가 대신 싸웁니다`, 'sys');
    render();
  }
  if (seat) { sfx('close'); toast(`${seat.nick} 님이 나갔습니다`); }
  broadcastLobby();
}

function hostOnMsg(peer, m) {
  if (!ROOM || !m) return;
  const seat = ROOM.seats.find((s) => s.id === peer);
  switch (m.t) {
    case 'ready':
      if (seat && ROOM.phase === 'lobby') { seat.ready = !!m.v; sfx(m.v ? 'select' : 'click'); broadcastLobby(); }
      break;
    case 'answer':
      answerAsk(peer, m.rid, m.v);
      break;
    case 'pickHover':
      if (G && pickHostPeer === peer && Number.isInteger(m.i)) emit('pickHover', { i: m.i });
      break;
    case 'chat': {
      const p = G && G.players.find((x) => x.peer === peer);
      if (p) playerSay(m.text, p);
      break;
    }
    case 'bye':
      globalThis.NET.drop(peer);
      hostOnLeave(peer);
      break;
  }
}

function kickSeat(id) {
  const i = ROOM.seats.findIndex((s) => s.id === id);
  if (i < 0) return;
  const s = ROOM.seats[i];
  if (s.kind === 'host') return;
  ROOM.seats.splice(i, 1);
  if (s.kind === 'guest') {
    if (s.cid) ROOM.banned.add(s.cid);
    globalThis.NET.send(s.id, { t: 'kicked' });
    globalThis.NET.drop(s.id);
    toast(`${s.nick} 님을 내보냈습니다`);
  }
  sfx('close');
  broadcastLobby();
}

function addAI() {
  if (ROOM.seats.length >= MAX_SEATS) return;
  let k = 1;
  while (ROOM.seats.some((s) => s.nick === `AI ${k}`)) k++;
  ROOM.seats.push({ id: `ai${++aiSeq}`, kind: 'ai', nick: `AI ${k}`, ready: true });
  sfx('select');
  broadcastLobby();
}

const canStart = () => ROOM && ROOM.seats.length >= 4 && ROOM.seats.every((s) => s.ready);

async function startOnline() {
  if (!canStart()) return;
  const N = globalThis.NET;
  const seats = ROOM.seats.slice();
  const roles = shuffle(ROLE_SETS[seats.length].slice());
  const pool = shuffle(HEROES.slice());
  const specs = seats.map((st, i) => ({
    id: i, role: roles[i], nick: st.nick, cid: st.cid || '', color: st.color || '',
    ctrl: st.kind === 'host' ? 'local' : st.kind === 'guest' ? 'remote' : 'ai',
    peer: st.kind === 'guest' ? st.id : null,
  }));
  const humans = specs.filter((s) => s.ctrl !== 'ai');
  humans.forEach((h) => { h.options = pool.splice(0, 3); });
  ROOM.phase = 'pick';
  const tok = ++pickToken;
  broadcastLobby();
  const PICK_SEC = 30;
  const picks = await Promise.all(humans.map((h) => (h.ctrl === 'local'
    ? pickHero(h.role, h.options, PICK_SEC).then((id) => { if (tok === pickToken) showWaiting('다른 장수들이 고르는 중…'); return id; })
    : askRemote(h, 'hero', { role: h.role, options: h.options.map((x) => x.id), sec: PICK_SEC }, PICK_SEC))));
  if (tok !== pickToken || !ROOM) return; // 그새 방을 닫았거나 취소됨
  humans.forEach((h, i) => {
    h.hero = h.options.find((x) => x.id === picks[i]) || h.options[rand(h.options.length)];
    pool.push(...h.options.filter((x) => x !== h.hero));
  });
  shuffle(pool);
  for (const s of specs) {
    if (!s.hero) s.hero = pool.pop();
    if (s.ctrl === 'remote' && !N.conns.has(s.peer)) { s.ctrl = 'ai'; s.peer = null; } // 고르는 사이 나감
  }
  ROOM.phase = 'game';
  broadcastLobby();
  beginGame(specs.map((s) => makePlayer(s.id, s.role, s.hero, {
    isHuman: s.ctrl === 'local', ctrl: s.ctrl, peer: s.peer, cid: s.cid, nick: s.nick, color: s.color,
  })));
}

/** 방장: 게임을 끝내고 모두 방으로 */
function backToLobby() {
  if (!ROOM) { showStart(); return; }
  gameToken++;
  pickToken++;
  actionResolver = null;
  dropAsks();
  timerReset();
  if (G) { spotCloseLocal(); G = null; }
  resetBoard();
  ROOM.phase = 'lobby';
  for (const s of ROOM.seats) if (s.kind === 'guest') s.ready = false;
  broadcastLobby();
  showLobby();
}

/* 참가자 ─────────────────────────── */

function guestOnMsg(m) {
  if (!m) return;
  switch (m.t) {
    case 'lobby': {
      const wasGame = LOBBY && LOBBY.phase !== 'lobby';
      LOBBY = m;
      if (m.phase === 'lobby') {
        if (G) endLocalGame();
        if (wasGame || !PROMPT.cancel) showLobby();
      } else if (m.phase === 'pick') {
        if (!PROMPT.cancel) showWaiting('장수를 나눠 주는 중…');
      } else if (G && !PROMPT.cancel && !G.over) {
        closeModal(); // 다시 연결됨
      }
      break;
    }
    case 'state': applySnapshot(m.s); break;
    case 'ev': if (G) playEvent(m.type, m.data); break;
    case 'ask': onGuestAsk(m); break;
    case 'cancel': onGuestCancel(m.rid); break;
    case 'kicked':
      quitOnline();
      showStart();
      toast('방장이 당신을 내보냈습니다');
      break;
    case 'deny':
      quitOnline();
      showJoin('', m.why);
      break;
    case 'closed':
      quitOnline();
      endLocalGame();
      showStart();
      toast('방장이 방을 닫았습니다');
      break;
  }
}

/** 방장 상태를 받아 내 화면용 게임 상태를 만든다 */
function applySnapshot(s) {
  const fresh = !G || G.gid !== s.gid;
  if (fresh) {
    gameToken++;
    timerReset();
    G = { gid: s.gid, chat: [], unread: 0, spot: null, ui: { awaiting: false, selected: null }, fx: {}, discard: [], sus: {}, log: [] };
    resetBoard();
    MOOD.clear();
    applyField(s.field);
  }
  const players = s.players.map((x) => ({
    id: x.id, hero: HEROES.find((h) => h.id === x.hero), nick: x.nick, color: okColor(x.color), ctrl: x.ai ? 'ai' : 'remote',
    isHuman: x.id === s.me, role: x.role, hp: x.hp, maxHp: x.maxHp, alive: x.alive, revealed: x.revealed,
    hand: x.hand || new Array(x.n).fill(null), equip: x.equip, slashUsed: x.slashUsed, extraSlash: x.extraSlash, rage: 0,
  }));
  Object.assign(G, {
    players, round: s.round, current: s.cur == null ? null : players[s.cur], over: s.over, field: s.field,
    spd: s.spd || 1.5, deck: { length: s.deck }, discard: { length: s.disc || 0, top: s.dtop || null, list: s.dlist || [] }, fx: s.fx || {}, log: s.log,
  });
  // 고르고 있던 카드를 새 상태의 같은 카드로 바꿔 끼운다
  const me = meP();
  const same = (c) => c && me.hand.find((x) => x.id === c.id);
  if (G.ui.selected) G.ui.selected = same(G.ui.selected) || null;
  if (HAND.drag) {
    const c = same(HAND.drag.card);
    if (c) { HAND.drag.card = c; G.ui.selected = c; } else { HAND.drag = null; hideAim(); }
  }
  render();
  if (fresh) renderChat();
  applySpeed();
}

function quitOnline() {
  const N = NETW();
  if (N) N.close();
  ROOM = null;
  LOBBY = null;
  pickToken++;
  PROMPT.cancel = null;
  dropAsks();
}

function leaveRoom() {
  const N = NETW();
  if (N && N.role === 'host') N.broadcast({ t: 'closed' });
  if (N && N.role === 'guest') N.toHost({ t: 'bye' });
  // 마지막 메시지가 나간 뒤 연결을 닫는다
  const wasGame = !!G;
  setTimeout(quitOnline, 200);
  if (N) N.role = null; // 곧바로 혼자 하기 화면 기준으로
  gameToken++;
  timerReset();
  if (wasGame) { spotCloseLocal(); G = null; resetBoard(); }
  showStart();
}

function guestOnClosed() {
  if (G && !G.over && LOBBY) { showReconnect(); return; }
  quitOnline();
  endLocalGame();
  showStart();
  toast('방과 연결이 끊겼습니다');
}

function showReconnect() {
  const code = lastCode || (LOBBY && LOBBY.code);
  {
    openModal(`
      <h2>연결이 끊겼습니다</h2>
      <p class="sub">화면이 꺼지거나 네트워크가 바뀌면 끊길 수 있습니다. 그동안 AI가 대신 싸웁니다.</p>
      <button class="primary big" data-act="re">다시 연결</button>
      <button class="ghost" data-act="out">나가기</button>`);
    setModalHandler((e) => {
      if (e.target.closest('[data-act="re"]')) {
        netAttempt = 'rejoin';
        showWaiting(`방 ${code}에 다시 들어가는 중…`, '취소');
        globalThis.NET.join(code, { nick: myNick(), cid: myCid(), ver: APP_VERSION, color: myColor() });
      }
      if (e.target.closest('[data-act="out"]')) leaveRoom();
    });
  }
}

/* 방 화면 (방장·참가자 공용) ─────────────────── */

function inviteLink(code) {
  return `${location.origin}${location.pathname}#room=${code}`;
}

function showLobby() {
  const host = NETW()?.role === 'host';
  const L = host ? lobbyView('host') : LOBBY;
  if (!L) { showStart(); return; }
  if (L.phase !== 'lobby') { showWaiting(L.phase === 'pick' ? '장수를 고르는 중…' : '게임 진행 중…'); return; }
  const me = L.seats.find((s) => s.id === L.you);
  const guests = L.seats.filter((s) => s.kind === 'guest');
  const allReady = guests.every((s) => s.ready);
  const n = L.seats.length;
  const rows = L.seats.map((s) => {
    const tag = s.kind === 'host' ? '<span class="tag host">방장</span>'
      : s.kind === 'ai' ? '<span class="tag ai">AI</span>'
        : s.ready ? '<span class="tag ok">준비완료</span>' : '<span class="tag wait">대기 중</span>';
    const mine = s.id === L.you;
    const kick = host && s.kind !== 'host' ? `<button class="kick" data-kick="${esc(s.id)}">${s.kind === 'ai' ? '빼기' : '강퇴'}</button>` : '';
    return `<li class="${mine ? 'mine' : ''}${s.kind === 'ai' ? ' ai' : ''}">
      <span class="seal">${s.kind === 'host' ? '主' : s.kind === 'ai' ? '機' : '客'}</span>
      <b${nickStyle(okColor(s.color))}>${esc(s.nick)}</b>${mine ? '<small>(나)</small>' : ''}${tag}${kick}</li>`;
  }).join('') + Array.from({ length: MAX_SEATS - n }, () => '<li class="empty"><span class="seal">空</span>빈 자리</li>').join('');

  let foot;
  if (host) {
    const why = n < 4 ? `${4 - n}명 더 필요합니다 (AI 추가 가능)` : !allReady ? '모두 준비완료를 눌러야 시작할 수 있습니다' : `${n}명으로 시작합니다`;
    foot = `
      <div class="label sm">연출 속도</div>
      ${speedSeg()}
      <p class="sub small">${why}</p>
      <div class="btns">
        <button data-act="ai" ${n >= MAX_SEATS ? 'disabled' : ''}>AI 추가</button>
        <button class="primary" data-act="go" ${canStart() ? '' : 'disabled'}>시작</button>
      </div>
      <button class="ghost" data-act="leave">방 닫기</button>`;
  } else {
    const ready = me && me.ready;
    foot = `
      <p class="sub small">${ready ? '방장이 시작하기를 기다리는 중…' : '준비되면 아래 버튼을 누르세요'}</p>
      <button class="big ${ready ? '' : 'primary'}" data-act="ready">${ready ? '준비 취소' : '준비완료'}</button>
      <button class="ghost" data-act="leave">방 나가기</button>`;
  }
  openModal(`
    <h2>방 <span class="roomcode">${esc(L.code)}</span> <small class="ver">${APP_VERSION}</small></h2>
    <p class="sub">친구에게 코드나 초대 링크를 보내세요. 4~7명이 모이면 시작합니다.</p>
    <button class="share" data-act="share">초대 링크 보내기</button>
    <ul class="lobby">${rows}</ul>
    ${foot}`, 'lobbysheet');
  setModalHandler((e) => {
    const k = e.target.closest('[data-kick]');
    if (k && host) { kickSeat(k.dataset.kick); return; }
    const sp = e.target.closest('[data-spd]');
    if (sp && host) { settings.speed = sp.dataset.spd; saveSettings(); applySpeed(); sfx('select'); showLobby(); return; }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    switch (act.dataset.act) {
      case 'ai': if (host) addAI(); break;
      case 'go': if (host) { sfx('turn'); startOnline(); } break;
      case 'ready':
        if (!host && me) { sfx('select'); globalThis.NET.toHost({ t: 'ready', v: !me.ready }); }
        break;
      case 'share': shareInvite(L.code); break;
      case 'leave': leaveRoom(); break;
    }
  });
}

async function shareInvite(code) {
  const url = inviteLink(code);
  const text = `천하쟁패 방 ${code}에 들어오세요`;
  try {
    if (navigator.share) { await navigator.share({ title: '천하쟁패', text, url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try {
    await navigator.clipboard.writeText(`${text}: ${url}`);
    toast('초대 링크를 복사했습니다');
  } catch (e) {
    toast(`코드: ${code}`);
  }
}

/* 방장 → 참가자 상태 전송 ─────────────────── */

let stateDirty = false;
function markDirty() {
  if (stateDirty) return;
  stateDirty = true;
  queueMicrotask(flushState);
}
function flushState() {
  if (!stateDirty) return;
  stateDirty = false;
  if (!G || !isHostOnline()) return;
  for (const p of G.players) if (p.ctrl === 'remote' && p.peer) globalThis.NET.send(p.peer, { t: 'state', s: snapshot(p.id) });
}

/** vid 가 볼 수 있는 것만 담은 상태 (남의 손패·숨은 정체는 빼고) */
function snapshot(vid) {
  return {
    gid: G.gid, field: G.field, me: vid, round: G.round, cur: G.current ? G.current.id : null, over: G.over, spd: speedMul(), deck: G.deck.length, disc: G.discard.length, dtop: G.discard.length ? G.discard[G.discard.length - 1].k : null, dlist: G.discard.map((c) => c.k), fx: G.fx,
    players: G.players.map((p) => ({
      id: p.id, hero: p.hero.id, nick: p.nick || '', color: p.color || '', ai: p.ctrl === 'ai',
      role: p.role === 'lord' || p.revealed || G.over || p.id === vid ? p.role : null,
      hp: p.hp, maxHp: p.maxHp, alive: p.alive, revealed: p.revealed,
      n: p.hand.length, hand: p.id === vid ? p.hand : null,
      equip: p.equip, slashUsed: p.slashUsed, extraSlash: p.extraSlash,
    })),
    log: G.log.slice(-80).map((e) => ({ text: logFor(e, vid), cls: e.cls })),
  };
}

function bindNet() {
  const N = NETW();
  if (!N) return;
  N.on('hostReady', (code) => {
    netAttempt = null;
    ROOM = { code, seats: [{ id: 'host', kind: 'host', nick: myNick(), ready: true, cid: myCid(), color: myColor() }], phase: 'lobby', banned: new Set() };
    sfx('open');
    showLobby();
  });
  N.on('join', (peer, meta) => { if (N.role === 'host') hostOnJoin(peer, meta); });
  N.on('leave', (peer) => { if (N.role === 'host') hostOnLeave(peer); });
  N.on('msg', (from, m) => {
    if (N.role === 'host') hostOnMsg(from, m);
    else if (N.role === 'guest') guestOnMsg(m);
  });
  N.on('connected', () => {
    if (netAttempt !== 'rejoin') showWaiting('방 정보를 받는 중…', '취소');
    netAttempt = null;
  });
  N.on('closed', guestOnClosed);
  N.on('error', (msg) => {
    const a = netAttempt;
    netAttempt = null;
    if (a === 'rejoin' && G) { toast(msg); showReconnect(); return; }
    ROOM = null;
    LOBBY = null;
    if (a === 'join') showJoin(lastCode, msg);
    else { endLocalGame(); showStart(); toast(msg); }
  });
  // 방장이 앱을 닫으면 참가자에게 알린다
  addEventListener('pagehide', () => { if (N.role === 'host') N.broadcast({ t: 'closed' }); });
}

function applySound() {
  if (globalThis.SFX) { globalThis.SFX.setEnabled(settings.sound); if (globalThis.SFX.setMusic) globalThis.SFX.setMusic(settings.music); }
  applySpeed();
  const b = IN_BROWSER && $('#soundBtn');
  if (b) {
    b.innerHTML = settings.sound
      ? '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
  }
}

/* ───────── 입력 처리 ───────── */

function onCardTap(cid) {
  const me = meP();
  const card = me.hand.find((c) => c.id === cid);
  if (!card || !G.ui.awaiting) return; // 내 차례가 아니면 크게 보기만 한다
  const reason = whyNot(me, card);
  if (reason) {
    toast(reason);
    G.ui.selected = null;
    render();
    return;
  }
  const t = targetsFor(me, card);
  if (G.ui.selected === card) {
    if (!t) { submitAction({ type: 'play', card }); return; }
    // 대상이 필요한 카드를 한 번 더 누르면 선택을 푼다 (취소 버튼 대신)
    G.ui.selected = null;
    render();
    return;
  }
  sfx('select');
  G.ui.selected = card;
  render();
}

/* ───────── 정보 창: 장수·카드를 누르면 가운데에 자세히 ───────── */
let INFO_BACK = [];
let INFO_CUR = '';
let INFO_NEST = false;
function infoOpen(html) {
  if (!IN_BROWSER) return;
  if (!INFO_NEST) INFO_BACK = [];
  INFO_NEST = false;
  INFO_CUR = html;
  let el = document.getElementById('info');
  if (!el) {
    el = document.createElement('div');
    el.id = 'info';
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-card]');
      if (e.target.closest('[data-act="iback"]')) { infoBack(); return; }
      if (c && e.target.closest('.if-box')) { INFO_BACK.push(INFO_CUR); INFO_NEST = true; showCardInfo(c.dataset.card); return; }
      const a = e.target.closest('[data-art]');
      if (a) { showArt(HEROES.find((h) => h.id === a.dataset.art)); return; }
      if (e.target === el || e.target.closest('[data-act="iclose"]')) infoClose();
    });
    document.body.appendChild(el);
  }
  const back = INFO_BACK.length ? '<button class="if-back" data-act="iback" aria-label="뒤로">←</button>' : '';
  el.innerHTML = `<div class="if-box${back ? ' nested' : ''}">${back}${html}<button class="if-x" data-act="iclose" aria-label="닫기">✕</button></div>`;
  el.className = 'show';
  sfx('click');
}
function infoBack() {
  const prev = INFO_BACK.pop();
  if (prev === undefined) { infoClose(); return; }
  INFO_NEST = true;
  infoOpen(prev);
}
function infoClose() {
  INFO_BACK = [];
  const av = IN_BROWSER && document.getElementById('artView');
  if (av) av.className = '';
  const el = IN_BROWSER && document.getElementById('info');
  if (el) el.className = '';
}

/** 장수마다 이름난 한마디 — 원본 그림을 크게 볼 때 그림 위에 새긴다.
 * 정사·연의에 전하는 말과 일화. by 가 있는 것은 누군가 한 말이라 따옴표를 붙이고, 출처를 다음 줄에 적는다. */
const QUOTES = {
  // 그 인물을 두고 이름난 사람이 남긴 한마디 + 누가 했는지(이름만). by 가 있으면 따옴표로 감싼다
  // 확정된 문구
  liubei: { t: '지금 천하의 영웅은 오직 그대와 나뿐이오.', by: '조조' },
  guanyu: { t: '술이 식기 전에 돌아오겠소.', by: '관우' },
  zhangfei: { t: '연인 장익덕이 여기 있다!\n누가 나와 죽기로 싸우겠느냐!', by: '장비' },
  zhaoyun: { t: '이 어린것 때문에\n하마터면 귀한 장수 하나를 잃을 뻔했구나!', by: '유비' },
  zhuge: { t: '참으로 천하의 기재로다.', by: '사마의' },
  huangzhong: { t: '‘늙었다’는 한마디에 분이 올라,\n정군산에서 하후연의 목을 베다.' },
  caocao: { t: '태평한 세상의 능신이요,\n어지러운 세상의 간웅이다.', by: '허소' },
  simayi: { t: '세상을 사는 길은 곧\n변화에 응하는 길이다.', by: '사마의' },
  zhangliao: { t: '적이 앞에 있는데,\n장수가 어찌 사사로운 원한을 품으랴.', by: '장료' },
  sunquan: { t: '총명하고 어질며,\n큰 지략을 지닌 군주로다.', by: '조자' },
  zhouyu: { t: '주유를 낳고서,\n어찌 제갈량을 또 낳았는가!', by: '주유' },
  luxun: { t: '이름은 서생이나, 실로 영웅의 재주라.', by: '감택' },
  lubu: { t: '마중적토(馬中赤兔), 인중여포(人中呂布).' },
  diaochan: { t: '달이 그 얼굴을 보고\n부끄러워 구름 뒤로 숨었다.' },
  huatuo: { t: '화타는 죽고 그 책마저 타 버렸으니,\n다시는 청낭서를 볼 수 없으리.' },
};


/** 대사를 줄마다 나눈다. 누가 한 말이면 앞뒤에 따옴표 */
function quoteLines(id) {
  const q = QUOTES[id];
  if (!q) return '';
  const lines = q.t.split('\n');
  if (q.by) { lines[0] = `“${lines[0]}`; lines[lines.length - 1] += '”'; }
  return lines.map((l) => `<span class="ln">${l}</span>`).join('');
}
/** 한 줄도 넘치지 않도록 글자 크기를 줄인다 (너무 작아지면 그때는 줄을 바꾼다) */
function fitQuote(el) {
  const p = el.querySelector('.av-q');
  if (!p) return;
  p.style.fontSize = '';
  let size = parseFloat(getComputedStyle(p).fontSize);
  const over = () => [...p.children].some((ln) => ln.scrollWidth > p.clientWidth + 1);
  while (over() && size > 13) { size -= 1; p.style.fontSize = `${size}px`; }
  p.classList.toggle('wrap', over());
}

function showArt(h) {
  if (!IN_BROWSER) return;
  let el = document.getElementById('artView');
  if (!el) {
    el = document.createElement('div');
    el.id = 'artView';
    el.addEventListener('click', () => { el.className = ''; });
    document.body.appendChild(el);
  }
  el.innerHTML = `<figure class="av-fig ${FACTION_CLASS[h.faction]}">
    <img src="art/${h.id}.jpg" alt="${h.name}" onerror="this.src='${porSrc(h, 'normal')}'">
    <figcaption>
      <p class="av-q">${quoteLines(h.id)}</p>${QUOTES[h.id] && QUOTES[h.id].by ? `<p class="av-by">— ${QUOTES[h.id].by}</p>` : ''}
      <span class="av-name"><i>${h.glyph}</i>${h.name}</span>
    </figcaption></figure>`;
  fitQuote(el);
  const img2 = el.querySelector('img');
  if (img2 && !img2.complete) img2.addEventListener('load', () => fitQuote(el), { once: true });
  requestAnimationFrame(() => { el.className = 'show'; });
  sfx('select');
}

const TYPE_NAME = { basic: '기본', tactic: '계략', equip: '장비' };
const SLOT_NAME = { weapon: '무기', armor: '갑옷', horse: '말', scout: '척후', farm: '둔전' };

function showCardInfo(k) {
  const d = CARDS[k];
  if (!d) return;
  infoOpen(`<div class="if-card">
    <div class="${cardCls(k)} if-big">${cardFace(k)}</div>
    <div class="if-txt">
      <h3>${d.name} <small>${TYPE_NAME[d.type] || ''}${d.range ? ` · 사거리 ${d.range}` : ''}</small></h3>
      <p>${d.desc}</p>
    </div></div>`);
}

function showHeroInfo(p) {
  const me = meP();
  const h = p.hero;
  const mine = p === me;
  const show = p.role === 'lord' || p.revealed || G.over || mine;
  const eq = Object.entries(p.equip).filter(([, c]) => c).map(([slot, c]) => {
    const d = CARDS[c.k];
    const extra = slot === 'weapon' ? ` · 사거리 ${range(p)}` : '';
    return `<div class="if-eq" data-card="${c.k}">${icon(c.k)}<div><b>${d.name}</b> <small>${SLOT_NAME[slot] || '장비'}${extra}</small><p>${d.desc}</p></div></div>`;
  }).join('');
  const d = !mine && p.alive && me.alive ? dist(me, p) : null;
  infoOpen(`<div class="if-hero ${FACTION_CLASS[h.faction]}">
    <div class="if-por" data-art="${h.id}" title="눌러서 그림 크게 보기">${portraitHTML(h, p)}<span class="if-zoom">⤢</span></div>
    <div class="if-txt">
      <div class="if-nick"${nickStyle(nickColor(p, mine))}>${esc(p.nick || (mine ? myNick() : 'AI'))}</div>
      <h3>${h.name} <small>${h.faction}</small> ${roleBadge(p, show)}</h3>
      <div class="hp">${hearts(p)}</div>
      <div class="if-stat">체력 ${Math.max(0, p.hp)}/${p.maxHp} · 손패 ${p.hand.length}장 · 사거리 ${range(p)}${d !== null ? ` · 나와의 거리 ${d}` : ''}${p.alive ? '' : ' · 쓰러짐'}</div>
    </div></div>
    <div class="if-skill"><b>[${h.skill}]</b> ${h.desc}</div>
    <div class="if-skill last"><b>[유언 · ${h.last}]</b> ${h.lastDesc}</div>
    ${show && ROLES[p.role] ? `<div class="if-goal"><b>${ROLES[p.role].name}</b> — ${ROLES[p.role].goal}</div>` : ''}
    <div class="if-sec">장비</div>
    ${eq || '<div class="if-none">장착한 장비 없음 (사거리 1)</div>'}`);
}

function onSeatTap(pid) {
  const me = meP();
  const p = G.players[pid];
  if (G.ui.awaiting && G.ui.selected) {
    const t = targetsFor(me, G.ui.selected);
    if (t && t.includes(p)) {
      submitAction({ type: 'play', card: G.ui.selected, target: p });
      return;
    }
    if (t) { sfx('error'); toast('이 장수에게는 쓸 수 없습니다'); return; } // 대상 고르는 중: 정보 창 대신 알림만
  }
  showHeroInfo(p);
}

/** 장비에 마우스를 올리면 바로 옆에 효과를 띄운다 (누르면 자세한 정보 창) */
function bindHoverTip() {
  if (!IN_BROWSER) return;
  const tip = document.createElement('div');
  tip.id = 'hoverTip';
  document.body.appendChild(tip);
  let cur = null;
  const hide = () => { cur = null; tip.className = ''; };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('#opponents [data-info]');
    if (!el || el === cur) { if (!el) hide(); return; }
    const d = CARDS[el.dataset.info];
    if (!d) return;
    cur = el;
    tip.innerHTML = `<b>${d.name}</b><span>${d.desc}</span>`;
    const r = el.getBoundingClientRect();
    tip.className = 'show';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.right + 8;
    if (x + w > innerWidth - 6) x = r.left - w - 8;
    const y = Math.max(6, Math.min(innerHeight - h - 6, r.top + r.height / 2 - h / 2));
    tip.style.left = `${Math.max(6, x)}px`;
    tip.style.top = `${y}px`;
  });
  document.addEventListener('pointerdown', hide);
  addEventListener('scroll', hide, true);
}

/** 기록·대화의 카드·장수 이름을 누르면 정보 창 */
function openLink(e) {
  const c = e.target.closest('[data-card]');
  if (c) { e.stopPropagation(); showCardInfo(c.dataset.card); return true; }
  const h = e.target.closest('[data-hero]');
  if (h) { e.stopPropagation(); showHeroInfo(G.players[+h.dataset.hero]); return true; }
  return false;
}


/* ───────── 휴대폰은 홈 화면 웹앱으로만 ─────────
 * 브라우저 주소창·도구줄이 화면을 가려 가로 화면에서 '턴 종료'가 잘리고, 오프라인 실행도 안 된다.
 * 그래서 휴대폰 브라우저로 열면 환경별 설치 방법을 보여 준다. (PC 는 그대로 브라우저에서 한다) */
let installEvt = null;
if (IN_BROWSER) addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; const b = document.querySelector('#igInstall'); if (b) b.hidden = false; });

function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
}

function installGate(roomCode) {
  return false; // 설치 안내는 끄고 휴대폰도 브라우저에서 바로 한다
  if (!IN_BROWSER || isStandalone()) return false;
  if (!matchMedia('(pointer: coarse)').matches) return false; // PC
  if (sessionStorage.getItem('cheonha-browser-ok')) return false; // '브라우저에서 계속'을 고른 경우
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const kakao = /KAKAOTALK/i.test(ua);
  const inapp = kakao || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp/i.test(ua);
  const samsung = /SamsungBrowser/i.test(ua);
  const iosOther = ios && /CriOS|FxiOS|EdgiOS|Whale/i.test(ua);
  const share = '<svg class="ig-ic" viewBox="0 0 24 24"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 11v9h14v-9"/></svg>';
  let steps;
  if (inapp) {
    steps = [
      kakao ? '아래 <b>다른 브라우저로 열기</b>를 누르세요.' : `오른쪽 위(또는 아래) <b>⋯ 메뉴</b> → <b>${ios ? 'Safari로 열기' : '다른 브라우저로 열기'}</b>를 누르세요.`,
      `열린 ${ios ? 'Safari' : '브라우저'}에서 이 화면의 안내대로 홈 화면에 추가하세요.`,
    ];
  } else if (ios) {
    steps = [
      iosOther ? `주소창 오른쪽의 <b>공유</b> ${share} 버튼을 누르세요.` : `화면 아래(또는 위)의 <b>공유</b> ${share} 버튼을 누르세요.`,
      '목록을 내려 <b>홈 화면에 추가</b>를 누르세요.',
      '오른쪽 위 <b>추가</b>를 누른 뒤, 홈 화면의 <b>천하쟁패</b> 아이콘으로 여세요.',
    ];
  } else if (samsung) {
    steps = [
      '아래 <b>앱 설치</b> 버튼을 누르거나, 화면 아래 <b>≡ 메뉴</b> → <b>현재 페이지 추가</b> → <b>홈 화면</b>을 고르세요.',
      '홈 화면의 <b>천하쟁패</b> 아이콘으로 여세요.',
    ];
  } else {
    steps = [
      '아래 <b>앱 설치</b> 버튼을 누르거나, 오른쪽 위 <b>⋮ 메뉴</b> → <b>앱 설치</b>(또는 <b>홈 화면에 추가</b>)를 고르세요.',
      '홈 화면의 <b>천하쟁패</b> 아이콘으로 여세요.',
    ];
  }
  const el = document.createElement('div');
  el.id = 'installGate';
  el.innerHTML = `<div class="ig-box">
    <img class="ig-logo" src="icons/icon-192.png" alt="">
    <h2>천하쟁패는 앱으로 설치해서 즐겨 주세요</h2>
    <p class="muted">홈 화면에 추가하면 전체 화면으로 열리고, 인터넷이 없어도 실행됩니다.</p>
    <ol class="ig-steps">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
    ${kakao ? '<button class="primary big" id="igExternal">다른 브라우저로 열기</button>' : ''}
    ${!ios && !inapp ? `<button class="primary big" id="igInstall"${installEvt ? '' : ' hidden'}>앱 설치</button>` : ''}
    ${roomCode ? `<p class="ig-room">초대받은 방 코드 <b>${esc(roomCode)}</b><br><small class="muted">설치한 앱에서 <b>방 참가</b>를 누르고 이 코드를 넣으세요.</small></p>` : ''}
    <button class="ig-skip" id="igSkip">설치하지 않고 브라우저에서 하기</button>
  </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', async (e) => {
    if (e.target.closest('#igExternal')) {
      location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href);
    } else if (e.target.closest('#igInstall') && installEvt) {
      installEvt.prompt();
      try { await installEvt.userChoice; } catch (err) { /* 무시 */ }
      installEvt = null;
    } else if (e.target.closest('#igSkip')) {
      sessionStorage.setItem('cheonha-browser-ok', '1');
      el.remove();
      if (roomCode) showJoin(roomCode); else showStart();
    }
  });
  return true;
}

function bind() {
  bindHoverTip();
  bindHand();
  $('#opponents').addEventListener('click', (e) => {
    if (G && e.target.closest('#discPile')) { showDiscard(); return; }
    // 카드를 골라 대상을 찾는 중에는 정보 창을 띄우지 않고, 자리(장비 포함)를 누르면 대상 고르기만 한다
    const aiming = G && G.ui.awaiting && G.ui.selected;
    const info = !aiming && e.target.closest('[data-info]');
    if (info && G) { showCardInfo(info.dataset.info); return; }
    const s = e.target.closest('[data-pid]');
    if (s && G) { onSeatTap(+s.dataset.pid); return; }
    // 고른 카드 내려놓기: 탁자의 빈 곳을 누르면 선택을 푼다 (취소 버튼 대신)
    if (aiming) { G.ui.selected = null; render(); }
  });
  $('#me').addEventListener('click', (e) => {
    if (!G) return;
    const info = e.target.closest('[data-info]');
    if (info) { toast(CARDS[info.dataset.info].desc); return; }
    if (e.target.closest('[data-act="myskill"]')) {
      const h = meP().hero;
      toast(`[${h.skill}] ${h.desc} / 유언 [${h.last}] ${h.lastDesc}`);
    }
  });
  $('#endBtn').addEventListener('click', () => {
    if (!G || !G.ui.awaiting) return;
    sfx('select');
    // 아직 쓸 수 있는 카드가 있으면 한 번 묻는다 (시간이 다 돼 가면 묻지 않고 바로 끝낸다)
    const me = meP();
    const left = me.hand.filter((c) => !whyNot(me, c)).length;
    if (!left || $('#endBtn').classList.contains('urgent')) { submitAction({ type: 'end' }); return; }
    const tok = gameToken;
    openModal(`
      <p class="ask">아직 쓸 수 있는 카드가 ${left}장 있습니다.<br>턴을 끝낼까요?</p>
      <div class="btns"><button data-opt="end" class="primary">턴 종료</button><button data-opt="no">취소</button></div>`, 'ask');
    setModalHandler((e) => {
      const btn = e.target.closest('[data-opt]');
      if (!btn) return;
      closeModal();
      if (btn.dataset.opt === 'end' && G && tok === gameToken && G.ui.awaiting) submitAction({ type: 'end' });
    });
  });
  $('#cancelBtn').addEventListener('click', () => { if (G) { G.ui.selected = null; render(); } });
  $('#logBar').addEventListener('click', (e) => { if (G && !openLink(e)) showLog(); });
  $('#modalSheet').addEventListener('click', (e) => { if (G && e.target.closest('.fulllog')) openLink(e); }, true);
  $('#chatList').addEventListener('click', (e) => { if (G) openLink(e); });
  $('#menuBtn').addEventListener('click', () => { if (G) showMenu(); else if (NETW()?.role) showLobby(); else showStart(); });
  $('#soundBtn').addEventListener('click', () => {
    settings.sound = !settings.sound;
    saveSettings();
    applySound();
    sfx('select');
  });
  $('#chatBtn').addEventListener('click', () => toggleChat());
  $('#chatClose').addEventListener('click', () => toggleChat(false));
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#chatInput');
    playerSay(input.value);
    input.value = '';
    // 휴대폰은 보낸 뒤 키보드를 내려 테이블 위 말풍선이 보이게 한다
    if (matchMedia('(pointer: coarse)').matches) input.blur();
  });
  $('#chatQuick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (b) playerSay(b.dataset.q);
  });
  $('#modalSheet').addEventListener('click', (e) => { if (modalHandler) modalHandler(e); });
}

/* ───────── 시작 ───────── */

if (IN_BROWSER) {
  bind();
  applySound();
  // 휴대폰 브라우저: 두 번 톡(확대)·두 손가락 확대를 막는다 (아이폰 사파리는 user-scalable=no 를 무시한다)
  if (IN_BROWSER) {
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouch < 320 && !e.target.closest('input, textarea')) {
        // 확대는 막되, 빠르게 연달아 누른 두 번째 탭이 씹히지 않도록 클릭은 직접 보내 준다
        e.preventDefault();
        const t = e.changedTouches && e.changedTouches[0];
        const el = t ? document.elementFromPoint(t.clientX, t.clientY) : e.target;
        if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: t ? t.clientX : 0, clientY: t ? t.clientY : 0 }));
      }
      lastTouch = now;
    }, { passive: false });
    ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  }
  // 장수 기본 초상과 카드 그림을 처음부터 받아 둔다 (게임 중에 처음 보이면서 깜빡이지 않게)
  if (IN_BROWSER) setTimeout(() => {
    HEROES.forEach((h) => warmImg(porSrc(h, 'normal')));
    Object.keys(CARDS).forEach((k) => warmImg(`cardimg/${k}.jpg`));
  }, 300);
  const L = globalThis.LINES;
  if (L) $('#chatQuick').innerHTML = L.quick.map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('');
  setInterval(timerTick, 100);
  bindNet();
  // 초대 링크(#room=ABCD)로 열면 바로 참가 화면
  const inv = /#room=([A-Z0-9]{4})/i.exec(location.hash);
  if (installGate(inv && inv[1].toUpperCase())) {
    // 휴대폰 브라우저: 홈 화면에 설치해서 열도록 안내만 띄운다
  } else if (inv) {
    history.replaceState(null, '', location.pathname + location.search);
    showJoin(inv[1].toUpperCase());
  } else showStart();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // 새 버전 자동 적용: 홈 화면 앱은 닫아도 메모리에 남아 있다가 그대로 다시 열리므로,
    // 다시 보일 때마다 새 버전을 확인하고, 새 버전이 켜지면 게임 중이 아닐 때 새로고침한다
    const hadCtrl = !!navigator.serviceWorker.controller;
    let pendingReload = false;
    const reloadIfIdle = () => {
      if (!pendingReload) return;
      if (G && !G.over) return; // 진행 중인 판은 끝까지 두고, 끝나거나 처음 화면에서 적용
      if (globalThis.NET && globalThis.NET.role) return; // 온라인 방에 들어가 있으면 미룸
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadCtrl) return; // 처음 설치될 때는 새로고침할 필요 없음
      pendingReload = true;
      reloadIfIdle();
    });
    setInterval(reloadIfIdle, 5000);
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
    }).catch(() => {});
  }
}
