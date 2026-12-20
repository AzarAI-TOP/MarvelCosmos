// ============================================================
// MarvelCosmos 应用编排 — 2D Obsidian Graph 风格
// 模式: overview (力导向总览) | character (角色星状) | chain (系列时间线)
// 交互: 拖拽节点 / 平移 / 滚轮缩放 / 点击聚焦 / 同节点点击 undo
// ============================================================
import {
  SERIES, MOVIES, CHARACTERS, seriesById, movieById, charById,
  moviesOfSeries, moviesOfChar, seriesEdges, charEdges,
} from './data.js';
import { Sim, BASE_PARAMS } from './layout.js';
import { buildGraph2d } from './graph2d.js';
import { View } from './view.js';
import { openCharacter, openMovie, closePanel } from './panel.js';

// 运行时错误收集 (QA 钩子; 先注册以覆盖初始化期错误)
window.__errs = [];
window.addEventListener('error', (e) => window.__errs.push(`ERR: ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => window.__errs.push(`REJ: ${e.reason}`));

const CHAR_EDGE = "#3b4261";      // 出演连线 (东京夜暗蓝)
const STAR_EDGE = "#7aa2f7";      // 角色星状连线 (东京夜蓝)
const CHAIN_GAP = 70;             // 时间线节点间净间距 (px)
const STAR_RADIUS = 270;          // 星状网络半径 (px)
const STAR_CHAR_SCALE = 1.75;     // 聚焦角色放大倍数 (星状模式的主角)
const CARD_CAP_FOCUS = 1.15;      // 聚焦模式电影卡片尺寸上限 (压过度数放大, 不喧宾夺主)
const FOCUS_MAX_S = 1.35;         // 聚焦模式取景最大缩放 (单片角色不会把卡片放到 400px)

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const hudStats = document.getElementById('hud-stats');
const focusChip = document.getElementById('focus-chip');
const resetBtn = document.getElementById('reset');
const tooltip = document.getElementById('tooltip');
const settingsEl = document.getElementById('settings');
const hintEl = document.getElementById('hint');
const legendNotesEl = document.querySelector('.legend-notes');
const seriesLegendEl = document.getElementById('series-legend');
const quickEl = document.getElementById('quick');
const quickInput = document.getElementById('quick-input');
const quickList = document.getElementById('quick-list');

// ---------- 图谱与物理 ----------
const graph = buildGraph2d({ SERIES, MOVIES, CHARACTERS, seriesById });
const sim = new Sim(graph.nodes, {}, 42);
// 节点从中心极小区块出发, 由运行时物理逐帧"绽放"成最终布局 (Obsidian 式开场)
// introBudget: 启动时排队的高强度积分预算 (每帧消耗, 布局在头几秒内成形)
// 种子/初值与求解器一致: 入场 700 步 = 求解暖机阶段, 规范化只是收尾
sim.reset(6);
let introBudget = 700;
let solveQueued = false; // 滑条改动 -> 请求确定性重解
let lastSolveT = -1e9;   // 重解节流 (~120ms 一次)
let layoutTarget = null; // [{x,y}] 布局目标 (临界阻尼弹簧追踪, 速度连续)
let dragRelax = 0;       // 拖拽释放后的物理松弛预算 (活物理响应邻居)
let introCanonicalized = false;
let overviewSnapshot = null; // 离开总览时的节点位置 (返回时还原)
let baseLayout = null;   // 默认参数下的基准布局 (入场规范化求解产出)
let glideBest = Infinity, glideBestT = 0; // 滑行进度跟踪 (停滞检测)

/** 发布新的滑行目标并重置停滞计时 */
function publishTarget(t) {
  layoutTarget = t;
  glideBest = Infinity;
  glideBestT = performance.now();
}

// 布局求解器: 默认布局 = 种子 42 全场求解的终态; 参数变化时从基准布局出发做
// 确定性松弛 -> 布局 = f(参数) 且随参数连续变化 (相邻参数的目标只差几十 px,
// 弹簧滑行才能平滑落位; 从随机初值全场重解会得到完全不同的折叠, 无法滑行到达)
const layoutNodes = graph.nodes.map(n => ({
  pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: n.radius,
}));
const layoutById = new Map(graph.nodes.map((n, i) => [n.id, layoutNodes[i]]));
const layoutSim = new Sim(layoutNodes, {}, 42);

// 出入度定标: 节点大小与连接数正相关 (对数缩放, 幅度加大 0.75~1.75x)
for (const n of graph.nodes) {
  const deg = n.role === "char" ? moviesOfChar(n.id).length : movieById[n.id].chars.length;
  n.sizeFactor = 0.75 + 0.55 * Math.log10(1 + deg);
  // 碰撞半径 (布局用): 角色圆盘半径 / 电影盒外接圆
  n.radius = n.role === "char"
    ? n.baseR * n.sizeFactor
    : Math.max(n.w0, n.h0) / 2 * n.sizeFactor;
}
// 求解器节点同步碰撞半径 (必须在尺寸定标之后, 否则求解器无视节点大小 -> 布局重叠)
graph.nodes.forEach((n, i) => { layoutNodes[i].radius = n.radius; });

// ---------- 入场动画: 按电影上映年份逐个浮现 (~8s 走完) ----------
const bootT = performance.now() / 1000;
let lastIntroFit = -10; // 绽放期相机跟随计时
const YEAR_MIN = 2008, YEAR_MAX = 2024, INTRO_S = 8;
for (const n of graph.nodes) {
  const year = n.role === "movie"
    ? n.data.year
    : Math.min(...moviesOfChar(n.id).map(m => m.year));
  n.appearAt = ((year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN)) * INTRO_S;
  n.opacity = 0;
  n.opacityTarget = 0;
  n.hoverDim = 1;
  n.drawDim = 0;
  n.scaleCur = 0.01;  // 出现时弹出
}

// ---------- 邻接表 (悬停聚焦用) ----------
const neighborsOf = new Map();
for (const n of graph.nodes) neighborsOf.set(n.id, new Set());
for (const [a, b] of seriesEdges()) { neighborsOf.get(a).add(b); neighborsOf.get(b).add(a); }
for (const [a, b] of charEdges()) { neighborsOf.get(a).add(b); neighborsOf.get(b).add(a); }
let hoverFocusSet = null; // 悬停时 = {节点 + 邻接}, 其余暗沉

// 弹簧静止长度按两端节点实际尺寸自适应 (长片名盒子需要更大间距)
const boxHalfW = (n) => n.role === "movie" ? n.w0 * n.sizeFactor / 2 : 0;
const charR = (n) => n.baseR * n.sizeFactor;
function buildSprings(target, resolver) {
  for (const [a, b] of seriesEdges()) {
    const A = resolver(a), B = resolver(b);
    target.addSpring(A, B, boxHalfW(graph.byId.get(a)) + boxHalfW(graph.byId.get(b)) + 64, 0.05);
  }
  for (const [a, b] of charEdges()) {
    const A = resolver(a), B = resolver(b);
    target.addSpring(A, B, boxHalfW(graph.byId.get(a)) + charR(graph.byId.get(b)) + 55, 0.03);
  }
}
buildSprings(sim, (id) => graph.byId.get(id));
buildSprings(layoutSim, (id) => layoutById.get(id));

/** 分块确定性求解: 每帧只跑一小块 (~4ms), 不阻塞渲染
 *  默认布局: 入场终态 (种子 42 暖机 700 步) + 300 步松弛 + 碰撞清扫
 *  参数变化: 从 baseLayout 复制后 300 步松弛 + 碰撞清扫 */
const SOLVE_CHUNK = 75;        // 每帧松弛步数
const SOLVE_WARM_STEPS = 300;  // 参数松弛总步数
const SOLVE_SWEEP_MAX = 40;
let solveJob = null; // {stage: 'warm'|'sweep', remaining, sweeps}

function applySimParams(target) {
  target.p.REPULSION = sim.p.REPULSION;
  target.p.REPULSION_CAP = sim.p.REPULSION_CAP;
  target.p.CENTER_K = sim.p.CENTER_K;
  target.p.COLLIDE_PAD = sim.p.COLLIDE_PAD;
  target.p.REST_MUL = sim.p.REST_MUL;
  target.p.K_MUL = sim.p.K_MUL;
}

function paramsDefault() {
  const p = sim.p;
  return p.REPULSION === BASE_PARAMS.REPULSION && p.CENTER_K === BASE_PARAMS.CENTER_K
    && p.COLLIDE_PAD === BASE_PARAMS.COLLIDE_PAD && p.REST_MUL === BASE_PARAMS.REST_MUL;
}

function startSolve() {
  layoutSim.reseed(42);   // 每次求解重置随机流: 同参数 -> 完全相同的布局
  if (!baseLayout) {
    // 入场规范化: 从入场物理的终态 (pos+vel) 继续求解 -> 默认布局
    layoutSim.p = { ...BASE_PARAMS };
    graph.nodes.forEach((n, i) => {
      layoutNodes[i].pos.x = n.pos.x; layoutNodes[i].pos.y = n.pos.y;
      layoutNodes[i].vel.x = n.vel.x; layoutNodes[i].vel.y = n.vel.y;
    });
  } else if (paramsDefault()) {
    publishTarget(baseLayout); // 默认参数: 直接回到基准布局
    return;
  } else {
    applySimParams(layoutSim);
    layoutNodes.forEach((ln, i) => {
      ln.pos.x = baseLayout[i].x; ln.pos.y = baseLayout[i].y;
      ln.vel.x = ln.vel.y = 0;
    });
  }
  solveJob = { stage: 'warm', remaining: SOLVE_WARM_STEPS, sweeps: 0 };
}

/** 接触阻尼: 对已侵入接触带的节点对清零相互接近速度 (必须在位置积分之前调用,
 *  否则弹簧压力每子步重新注入, 帧间侵入压不住)。
 *  不做提前带: 提前带会把大节点卡在邻居群里, 滑行永远收不了尾 */
function contactDamp() {
  const ns = graph.nodes, n = ns.length;
  const pad = sim.p.COLLIDE_PAD;
  for (let i = 0; i < n; i++) {
    const a = ns[i];
    for (let j = i + 1; j < n; j++) {
      const b = ns[j];
      const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
      const minD = (a.radius || 0) + (b.radius || 0) + pad;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD || d2 < 1e-12) continue; // 平方比较剪枝, 免去大多数开方
      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      const vn = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * ny;
      if (vn < 0) { // 相互接近: 各退一半, 使相对法向速度归零
        a.vel.x += nx * vn * 0.5; a.vel.y += ny * vn * 0.5;
        b.vel.x -= nx * vn * 0.5; b.vel.y -= ny * vn * 0.5;
      }
    }
  }
}

/** 两两净间距的最差违规 (px); 平方比较剪枝, 只对重叠对开方 */
function worstViolation(nodes, pad) {
  let worst = 0;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dx = a.pos.x - b.pos.x, dy = a.pos.y - b.pos.y;
      const minD = (a.radius || 0) + (b.radius || 0) + pad;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD) {
        const viol = minD - Math.sqrt(d2);
        if (viol > worst) worst = viol;
      }
    }
  }
  return worst;
}

/** 每帧推进一块求解; 返回 true 表示本轮求解完成并已发布新目标 */
function solveStep() {
  const job = solveJob;
  if (job.stage === 'warm') {
    const n = Math.min(SOLVE_CHUNK, job.remaining);
    layoutSim.warm(n, 0.08);
    job.remaining -= n;
    if (job.remaining <= 0) job.stage = 'sweep';
  } else {
    // 每帧最多 4 遍碰撞清扫, 直至最差违规 < 0.1px 或达到上限
    const pad = layoutSim.p.COLLIDE_PAD;
    let worst = worstViolation(layoutNodes, pad);
    for (let k = 0; k < 4 && worst >= 0.1 && job.sweeps < SOLVE_SWEEP_MAX; k++) {
      layoutSim.collide();
      job.sweeps++;
      worst = worstViolation(layoutNodes, pad);
    }
    if (worst < 0.1 || job.sweeps >= SOLVE_SWEEP_MAX) {
      finishSolve();
      return true;
    }
  }
  return false;
}

function finishSolve() {
  solveJob = null;
  if (!baseLayout) {
    // 首次求解 (入场规范化) 的终态即基准布局; 入场期间动过滑条则按当前参数再解一次
    baseLayout = layoutNodes.map(n => ({ x: n.pos.x, y: n.pos.y }));
    if (!paramsDefault()) solveQueued = true;
  }
  // 求解收尾探针: 记录发布目标时的真实最差违规
  window.__solveViol = Math.round(worstViolation(layoutNodes, layoutSim.p.COLLIDE_PAD) * 10) / 10;
  if (dragNode) return; // 拖拽优先: 不为正在拖拽的会话发布目标
  publishTarget(layoutNodes.map(n => ({ x: n.pos.x, y: n.pos.y })));
}

const view = new View(canvas);

// ---------- 模式 ----------
let mode = 'overview';
let focusId = null;
const undoStack = []; // {mode, focusId}, 点击同一节点时弹栈平滑返回

function hexToRgba(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}

function setEdgesFor() {
  if (mode === 'overview') {
    graph.setSeriesPairs(seriesEdges().map(([a, b]) =>
      [a, b, hexToRgba(seriesById[movieById[a].series].color, 0.55)]));
    graph.setCharPairs(charEdges().map(([a, b]) => [a, b, CHAR_EDGE]));
  } else if (mode === 'character') {
    graph.setSeriesPairs([]);
    graph.setCharPairs(moviesOfChar(focusId).map(m => [focusId, m.id, STAR_EDGE]));
  } else {
    const ms = moviesOfSeries(movieById[focusId].series);
    const col = seriesById[movieById[focusId].series].color;
    graph.setSeriesPairs(ms.slice(1).map((mv, i) => [ms[i].id, mv.id, col]));
    graph.setCharPairs([]);
  }
  graph.fadeInEdges();
}

function computeTargets() {
  if (mode === 'character') {
    const cNode = graph.byId.get(focusId);
    const ms = moviesOfChar(focusId);
    cNode.target.x = 0; cNode.target.y = 0;
    cNode.opacityTarget = 1;
    const set = new Set(ms.map(m => m.id));
    ms.forEach((m, i) => {
      const n = graph.byId.get(m.id);
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / ms.length;
      n.target.x = Math.cos(a) * STAR_RADIUS;
      n.target.y = Math.sin(a) * STAR_RADIUS;
      n.opacityTarget = 1;
    });
    for (const n of graph.nodes) {
      if (!set.has(n.id) && n.id !== focusId) n.opacityTarget = 0;
      n.scaleMul = n.id === focusId ? STAR_CHAR_SCALE : 1;
    }
  } else if (mode === 'chain') {
    const ms = moviesOfSeries(movieById[focusId].series);
    const set = new Set(ms.map(m => m.id));
    // 顺序排布: 依各盒宽度累计 (盒子大小不一)
    let x = 0;
    ms.forEach((mv, i) => {
      const n = graph.byId.get(mv.id);
      const sf = n.sizeFactor;
      if (i > 0) {
        const p = graph.byId.get(ms[i - 1].id);
        x += (p.w0 * p.sizeFactor + n.w0 * sf) / 2 + CHAIN_GAP;
      }
      n.target.x = x;
      n.target.y = 0;
      n.opacityTarget = 1;
    });
    const half = x / 2;
    ms.forEach((mv) => {
      const n = graph.byId.get(mv.id);
      n.target.x -= half;
    });
    for (const n of graph.nodes) {
      if (!set.has(n.id)) n.opacityTarget = 0;
      n.scaleMul = 1;
    }
  } else {
    for (const n of graph.nodes) {
      n.opacityTarget = 1;
      n.scaleMul = 1;
    }
  }
  graph.setCardCap(mode === 'overview' ? Infinity : CARD_CAP_FOCUS);
}

// ---------- HUD / 模式化界面状态 ----------
const HINT_OVERVIEW = '拖拽节点 · 空白平移 · 滚轮缩放 · 点击节点聚焦 · Ctrl+K 搜索';
const HINT_FOCUS = '点击同一节点返回上层 · 点击其他节点继续探索 · Esc 返回总览 · Ctrl+K 搜索';

const levelLabel = (l) => l.mode === 'character' ? charById[l.focusId].cn : movieById[l.focusId].cn;

function sep() {
  const s = document.createElement('span');
  s.className = 'crumb-sep';
  s.textContent = '›';
  return s;
}

function crumbBtn(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'crumb';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

/** 按 undoStack + 当前模式生成面包屑: 总览 › 角色 › 电影 */
function buildBreadcrumb() {
  const frag = document.createDocumentFragment();
  frag.appendChild(crumbBtn('总览', enterOverview));
  undoStack.forEach((l, i) => {
    if (l.mode === 'overview') return;
    frag.appendChild(sep());
    frag.appendChild(crumbBtn(levelLabel(l), () => jumpTo(i)));
  });
  frag.appendChild(sep());
  const cur = document.createElement('span');
  cur.className = 'crumb-cur';
  cur.textContent = levelLabel({ mode, focusId });
  frag.appendChild(cur);
  const meta = document.createElement('span');
  meta.className = 'crumb-meta';
  if (mode === 'character') {
    meta.textContent = `星状网络 · ${moviesOfChar(focusId).length} 部出演`;
  } else {
    const s = seriesById[movieById[focusId].series];
    meta.textContent = `${s.name}系列时间线 · ${moviesOfSeries(s.id).length} 部`;
  }
  frag.appendChild(meta);
  focusChip.replaceChildren(frag);
  focusChip.hidden = false;
}

function updateUI() {
  hudStats.textContent = `${MOVIES.length} 部电影 · ${SERIES.length} 个系列 · ${CHARACTERS.length} 位角色`;
  const inFocus = mode !== 'overview';
  // 滑条只驱动总览力导向; 聚焦模式的图例注记/系列行让位给内容
  settingsEl.hidden = inFocus;
  legendNotesEl.hidden = inFocus;
  seriesLegendEl.hidden = inFocus;
  resetBtn.hidden = !inFocus;
  hintEl.textContent = inFocus ? HINT_FOCUS : HINT_OVERVIEW;
  if (!inFocus) {
    focusChip.hidden = true;
    focusChip.replaceChildren();
    return;
  }
  buildBreadcrumb();
}

// ---------- 视图适配 ----------
function panelW() {
  const p = document.getElementById('panel');
  return p.classList.contains('open') ? p.clientWidth : 0;
}

/** 固定控件占用的屏幕矩形 (HUD / 参数卡 / 返回按钮 / 详情面板): 取景需要避让 */
function chromeRects() {
  const out = [];
  const add = (el, m) => {
    if (!el || el.hidden) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    out.push({ x0: r.left - m, y0: r.top - m, x1: r.right + m, y1: r.bottom + m });
  };
  add(document.getElementById('hud'), 6);
  add(settingsEl, 8);
  add(resetBtn, 8);
  const pw = panelW();
  if (pw > 0) out.push({ x0: view.w - pw, y0: 0, x1: view.w, y1: view.h });
  return out;
}

/**
 * 取景: 把一组世界坐标盒 (geoms: {x,y,w,h}) 适配进可见区 (面板左侧),
 * 并逐盒避让固定控件 —— 有交叠就绕中心缩小 5%, 最多 14 次。
 * 只检查真实节点盒, 不检查聚合包围盒: 星状环的包围盒四角本来就是空的。
 */
function fitClear(geoms, pad, dur = 0.9, maxS = Infinity) {
  const W = view.w, H = view.h;
  const availW = W - panelW() - 24;
  const availH = H - 24;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of geoms) {
    x0 = Math.min(x0, g.x - g.w / 2); y0 = Math.min(y0, g.y - g.h / 2);
    x1 = Math.max(x1, g.x + g.w / 2); y1 = Math.max(y1, g.y + g.h / 2);
  }
  const bw = Math.max(x1 - x0, 1), bh = Math.max(y1 - y0, 1);
  const wcx = (x0 + x1) / 2, wcy = (y0 + y1) / 2;
  const cx = 12 + availW / 2, cy = H / 2;
  let s = Math.min(maxS, view.clampS(Math.min(availW / (bw + pad * 2), availH / (bh + pad * 2))));
  const chrome = chromeRects();
  const hits = (sc) => {
    for (const g of geoms) {
      const sx = cx + (g.x - wcx) * sc, sy = cy + (g.y - wcy) * sc;
      const bx0 = sx - g.w * sc / 2, by0 = sy - g.h * sc / 2;
      const bx1 = sx + g.w * sc / 2, by1 = sy + g.h * sc / 2;
      for (const c of chrome) {
        if (bx0 < c.x1 && bx1 > c.x0 && by0 < c.y1 && by1 > c.y0) return true;
      }
    }
    return false;
  };
  for (let k = 0; k < 14 && chrome.length && hits(s); k++) s *= 0.95;
  view.focus(wcx - (cx - W / 2) / s, wcy - (cy - H / 2) / s, s, dur);
}

function fitCharacter() {
  // 星状环 + 中心角色盘, 用最终尺寸 (scaleMul) 预算
  const ext = { w: 0, h: 0 };
  const cNode = graph.byId.get(focusId);
  graph.extent(cNode, ext, true);
  const geoms = [{ x: 0, y: 0, w: ext.w, h: ext.h }];
  for (const mv of moviesOfChar(focusId)) {
    const n = graph.byId.get(mv.id);
    graph.extent(n, ext, true);
    geoms.push({ x: n.target.x, y: n.target.y, w: ext.w, h: ext.h });
  }
  fitClear(geoms, 26, 0.9, FOCUS_MAX_S);
}

function fitChain() {
  const ext = { w: 0, h: 0 };
  const geoms = moviesOfSeries(movieById[focusId].series).map((mv) => {
    const n = graph.byId.get(mv.id);
    graph.extent(n, ext, true);
    return { x: n.target.x, y: n.target.y, w: ext.w, h: ext.h };
  });
  fitClear(geoms, 28, 0.9, FOCUS_MAX_S);
}

function fitOverview() {
  const ext = { w: 0, h: 0 };
  const geoms = [];
  if (layoutTarget) {
    // 滑行/复原途中: 按目标位置取景 (节点当前位置仍在过渡中)
    for (let i = 0; i < graph.nodes.length; i++) {
      graph.extent(graph.nodes[i], ext);
      geoms.push({ x: layoutTarget[i].x, y: layoutTarget[i].y, w: ext.w, h: ext.h });
    }
  } else {
    let vis = graph.nodes.filter(n => n.opacityTarget > 0);
    if (!vis.length) vis = graph.nodes; // 入场动画期间全部未浮现 -> 用全量位置取景
    for (const n of vis) {
      graph.extent(n, ext);
      geoms.push({ x: n.pos.x, y: n.pos.y, w: ext.w, h: ext.h });
    }
  }
  fitClear(geoms, 40, 0.9);
}

// ---------- 模式切换 ----------
/** 离开总览前记录节点位置: 聚焦模式会移动节点, 返回时按原布局平滑还原 */
function saveOverviewSnapshot() {
  if (introBudget > 0) return; // 入场绽放未结束: 交给绽放/规范化管道
  overviewSnapshot = layoutTarget
    ? layoutTarget.map(p => ({ x: p.x, y: p.y }))
    : graph.nodes.map(n => ({ x: n.pos.x, y: n.pos.y }));
}

function enterCharacter(id, fromUndo = false) {
  if (!fromUndo) undoStack.push({ mode, focusId });
  if (mode === 'overview') saveOverviewSnapshot();
  mode = 'character';
  focusId = id;
  hoverFocusSet = null;
  computeTargets();
  setEdgesFor();
  graph.highlight(graph.byId.get(id), 'char');
  openCharacter(charById[id], { onMovieClick: enterChain });
  updateUI();      // 先更新 HUD/控件可见性, 取景才能避让正确的控件
  fitCharacter();  // 面板已打开, 取景偏移到可见区
}

function enterChain(id, fromUndo = false) {
  if (!fromUndo) undoStack.push({ mode, focusId });
  if (mode === 'overview') saveOverviewSnapshot();
  mode = 'chain';
  focusId = id;
  hoverFocusSet = null;
  computeTargets();
  setEdgesFor();
  graph.highlight(graph.byId.get(id), 'movie');
  openMovie(movieById[id], { onCharClick: enterCharacter });
  updateUI();
  fitChain();
}

/** 点击同一节点: 弹栈平滑返回上一层状态 */
function undoFocus() {
  const prev = undoStack.pop();
  if (!prev || prev.mode === 'overview') enterOverview();
  else if (prev.mode === 'character') enterCharacter(prev.focusId, true);
  else enterChain(prev.focusId, true);
}

/** 面包屑跳转: 直接回到 undoStack 的第 i 层 (截断其后的历史) */
function jumpTo(stackIdx) {
  const target = undoStack[stackIdx];
  undoStack.length = stackIdx;
  if (!target || target.mode === 'overview') enterOverview();
  else if (target.mode === 'character') enterCharacter(target.focusId, true);
  else enterChain(target.focusId, true);
}

function enterOverview() {
  const fromFocus = mode !== 'overview';
  undoStack.length = 0;
  mode = 'overview';
  focusId = null;
  hoverFocusSet = null;
  computeTargets();
  setEdgesFor();
  graph.clearHighlight();
  if (fromFocus && overviewSnapshot) {
    // 复原离开前的总览布局: 聚焦模式移动过的节点直接复位 (位移可达数百 px, 弹簧
    // 滑行会被邻居卡住), opacity 置 0 与其余节点一起淡入, 掩盖世界坐标跳变
    graph.nodes.forEach((n, i) => {
      const p = overviewSnapshot[i];
      if (Math.hypot(p.x - n.pos.x, p.y - n.pos.y) > 0.5) {
        n.pos.x = p.x; n.pos.y = p.y;
        n.vel.x = n.vel.y = 0;
        n.opacity = 0;
      }
    });
    overviewSnapshot = null;
  }
  closePanel();
  updateUI();
  fitOverview();
}

// ---------- 交互 ----------
let hoverNode = null;
let downX = 0, downY = 0, downMoved = 0;
let dragNode = null, dragOffX = 0, dragOffY = 0;
let dragTarget = { x: 0, y: 0 }; // 被拖节点的帧同步跟随目标
let panLastX = 0, panLastY = 0;
let fling = []; // [{t, wx, wy}] 拖拽轨迹采样

function eventWorld(e) {
  const rect = canvas.getBoundingClientRect();
  return view.toWorld(e.clientX - rect.left, e.clientY - rect.top);
}

function tooltipFor(n) {
  let t = n.role === 'char'
    ? `${n.data.cn} · 角色`
    : `${n.data.cn} (${n.data.year}) · ${seriesById[n.data.series].name}系列`;
  if (n.id === focusId && mode !== 'overview') t += ' · 再次点击返回';
  return t;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 合成事件无活动指针 */ }
  downMoved = 0;
  downX = e.clientX; downY = e.clientY;
  const w = eventWorld(e);
  const n = graph.pick(w.x, w.y);
  if (n && mode === 'overview') {
    dragNode = n;
    dragOffX = w.x - n.pos.x;
    dragOffY = w.y - n.pos.y;
    // 关键: 初始化跟随目标为节点当前位置, 否则首个 pointermove 前
    // 节点会被弹簧拽向世界原点 (dragTarget 默认 0,0 -> 大闪现)
    dragTarget.x = n.pos.x;
    dragTarget.y = n.pos.y;
    n.pinned = true;
    if (layoutTarget) {
      layoutTarget = null; // 拖拽接管: 取消进行中的平滑追踪
      for (const o of graph.nodes) o.vel.x = o.vel.y = 0;
    }
    fling = [{ t: performance.now(), wx: w.x, wy: w.y }];
  } else {
    dragNode = null;
    panLastX = e.clientX; panLastY = e.clientY;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
  const rect = canvas.getBoundingClientRect();
  if (dragNode) {
    const w = view.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    // 只更新拖拽目标: 实际位置由主循环的强跟随弹簧逐帧平滑接近
    // (直接设位置会按 pointer 事件频率跳动, 与帧率不同步 -> 闪现)
    dragTarget.x = w.x - dragOffX;
    dragTarget.y = w.y - dragOffY;
    fling.push({ t: performance.now(), wx: w.x, wy: w.y });
    if (fling.length > 4) fling.shift();
    downMoved += Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY);
    downX = e.clientX; downY = e.clientY;
    tooltip.hidden = true;
    return; // 关键: 拖拽期间禁止落入平移分支 (否则视图与节点同动, 节点飞走)
  }
  if (e.buttons & 1) {
    // 平移
    view.panBy(e.clientX - panLastX, e.clientY - panLastY);
    panLastX = e.clientX; panLastY = e.clientY;
    downMoved += Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY);
    downX = e.clientX; downY = e.clientY;
    tooltip.hidden = true;
    return;
  }
  // 悬停
  const w = view.toWorld(e.clientX - rect.left, e.clientY - rect.top);
  hoverNode = graph.pick(w.x, w.y);
  if (hoverNode) {
    canvas.style.cursor = 'pointer';
    tooltip.hidden = false;
    tooltip.textContent = tooltipFor(hoverNode);
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY - 16}px`;
    // 总览悬停: 无关节点与连线暗沉 (Obsidian 式聚焦); 聚焦模式不暗化
    hoverFocusSet = mode === 'overview'
      ? new Set([hoverNode.id, ...neighborsOf.get(hoverNode.id)])
      : null;
  } else {
    canvas.style.cursor = 'grab';
    tooltip.hidden = true;
    hoverFocusSet = null;
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
  if (dragNode) {
    if (downMoved > 5) {
      // 真拖拽: 依轨迹给个甩出速度 (减弱并限速, 释放后平滑滑出)
      if (fling.length >= 2) {
        const a = fling[0], b = fling[fling.length - 1];
        const dt = Math.max((b.t - a.t) / 1000, 0.016);
        let fvx = ((b.wx - a.wx) / dt) * 0.18;
        let fvy = ((b.wy - a.wy) / dt) * 0.18;
        const fsp = Math.hypot(fvx, fvy);
        if (fsp > 500) { fvx *= 500 / fsp; fvy *= 500 / fsp; }
        dragNode.vel.x = fvx;
        dragNode.vel.y = fvy;
      }
      dragNode.pinned = false;
      dragNode = null;
      fling = [];
      dragRelax = 140; // 释放后物理松弛: 邻居回弹到位 (~0.6s)
      return;
    }
    // 未拖动: 视为点击, 走下方聚焦逻辑
    dragNode.pinned = false;
    dragNode = null;
    fling = [];
  }
  if (downMoved > 5 || e.button === 2) return;
  const rect = canvas.getBoundingClientRect();
  const w = view.toWorld(e.clientX - rect.left, e.clientY - rect.top);
  const node = graph.pick(w.x, w.y);
  if (node) {
    // 点击当前聚焦的同一节点 -> 平滑 undo 返回上一层
    if (focusId === node.id && mode !== 'overview') {
      undoFocus();
    } else if (node.role === 'char') {
      enterCharacter(node.id);
    } else {
      enterChain(node.id);
    }
  } else if (mode !== 'overview') {
    enterOverview();
  }
});

canvas.addEventListener('pointercancel', () => {
  // 系统打断拖拽 (窗口失焦/触摸取消): 释放节点并让它松弛回落
  if (!dragNode) return;
  dragNode.pinned = false;
  dragNode = null;
  fling = [];
  dragRelax = 140;
});

canvas.addEventListener('pointerleave', () => {
  hoverNode = null;
  hoverFocusSet = null;
  tooltip.hidden = true;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
  const rect = canvas.getBoundingClientRect();
  const fx = e.clientX - rect.left, fy = e.clientY - rect.top;
  view.zoomAt(fx, fy, Math.exp(-e.deltaY * 0.0012));
}, { passive: false });

// ---------- 快速切换器 (Ctrl+K / "/") ----------
const quickIndex = [
  ...CHARACTERS.map(c => ({
    kind: '角色', label: c.cn,
    meta: c.alias && c.alias !== c.cn ? `${c.en} · ${c.alias}` : c.en,
    keys: [c.cn, c.alias, c.en].filter(Boolean),
    weight: moviesOfChar(c.id).length,
    go: () => enterCharacter(c.id),
  })),
  ...MOVIES.map(m => ({
    kind: '电影', label: m.cn,
    meta: `${m.year} · ${seriesById[m.series].name}系列`,
    keys: [m.cn, m.en],
    weight: m.chars.length,
    go: () => enterChain(m.id),
  })),
  ...SERIES.map(s => ({
    kind: '系列', label: `${s.name}系列`,
    meta: `${moviesOfSeries(s.id).length} 部电影`,
    keys: [s.name, `${s.name}系列`],
    weight: 10,
    go: () => enterChain(moviesOfSeries(s.id)[0].id),
  })),
];

/** 匹配分: 完全相同 > 前缀 > 包含 > 子序列; 不匹配 = 0 */
function fuzzyScore(q, text) {
  const s = text.toLowerCase(), t = q.toLowerCase();
  if (s === t) return 100;
  if (s.startsWith(t)) return 90 - Math.min(20, s.length - t.length);
  const idx = s.indexOf(t);
  if (idx >= 0) return 70 - Math.min(30, idx);
  let i = 0;
  for (const ch of s) { if (ch === t[i]) i++; if (i === t.length) break; }
  return i === t.length ? 30 : 0;
}

function quickResults(q) {
  q = q.trim();
  if (!q) {
    // 空查询: 角色 / 电影 / 系列各取权重最高的几条
    const top = (kind, n) => quickIndex.filter(i => i.kind === kind)
      .sort((a, b) => b.weight - a.weight).slice(0, n);
    return [...top('角色', 3), ...top('电影', 3), ...top('系列', 2)];
  }
  return quickIndex
    .map(it => ({ it, sc: Math.max(...it.keys.map(k => fuzzyScore(q, k))) }))
    .filter(r => r.sc > 0)
    .sort((a, b) => b.sc - a.sc || KIND_RANK[a.it.kind] - KIND_RANK[b.it.kind] || b.it.weight - a.it.weight)
    .slice(0, 9)
    .map(r => r.it);
}

let quickHits = [], quickSel = 0;
const KIND_RANK = { '角色': 0, '电影': 1, '系列': 2 }; // 同分时: 角色 > 电影 > 系列

function markQuickSel() {
  [...quickList.children].forEach((li, i) => {
    li.classList.toggle('sel', i === quickSel);
    li.setAttribute('aria-selected', i === quickSel ? 'true' : 'false');
    if (i === quickSel) li.scrollIntoView({ block: 'nearest' });
  });
}

function renderQuick() {
  quickHits = quickResults(quickInput.value);
  if (quickSel >= quickHits.length) quickSel = 0;
  if (!quickHits.length) {
    const li = document.createElement('li');
    li.className = 'q-empty';
    li.textContent = '没有匹配的角色 / 电影 / 系列';
    quickList.replaceChildren(li);
    return;
  }
  quickList.replaceChildren(...quickHits.map((it, i) => {
    const li = document.createElement('li');
    li.className = 'q-item' + (i === quickSel ? ' sel' : '');
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', i === quickSel ? 'true' : 'false');
    const k = document.createElement('span'); k.className = 'q-kind'; k.textContent = it.kind;
    const l = document.createElement('span'); l.className = 'q-label'; l.textContent = it.label;
    const m = document.createElement('span'); m.className = 'q-meta'; m.textContent = it.meta;
    li.append(k, l, m);
    li.addEventListener('mousedown', (e) => { e.preventDefault(); chooseQuick(i); });
    li.addEventListener('mousemove', () => { if (quickSel !== i) { quickSel = i; markQuickSel(); } });
    return li;
  }));
}

function openQuick() {
  if (!quickEl.hidden) return;
  quickEl.hidden = false;
  quickInput.value = '';
  quickSel = 0;
  renderQuick();
  quickInput.focus();
}

function closeQuick() {
  quickEl.hidden = true;
  quickInput.blur();
}

function chooseQuick(i) {
  const it = quickHits[i];
  if (!it) return;
  closeQuick();
  it.go();
}

quickInput.addEventListener('input', () => { quickSel = 0; renderQuick(); });
quickEl.addEventListener('mousedown', (e) => { if (e.target === quickEl) closeQuick(); });

// ---------- 系列配色行 (点色块 -> 该系列时间线) ----------
for (const s of SERIES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sl-dot';
  b.dataset.series = s.id;
  b.title = `${s.name}系列`;
  b.setAttribute('aria-label', `${s.name}系列 · 查看时间线`);
  b.style.setProperty('--c', s.color);
  seriesLegendEl.appendChild(b);
}
seriesLegendEl.addEventListener('click', (e) => {
  const b = e.target.closest('.sl-dot');
  if (!b) return;
  const first = moviesOfSeries(b.dataset.series)[0];
  if (first) enterChain(first.id);
});

window.addEventListener('keydown', (e) => {
  if (!quickEl.hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closeQuick(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (quickHits.length) { quickSel = (quickSel + 1) % quickHits.length; markQuickSel(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (quickHits.length) { quickSel = (quickSel - 1 + quickHits.length) % quickHits.length; markQuickSel(); } }
    else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); chooseQuick(quickSel); }
    return;
  }
  const tg = e.target;
  const typing = tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable);
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openQuick(); return; }
  if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); openQuick(); return; }
  if (e.key === 'Escape' && mode !== 'overview') enterOverview();
});
resetBtn.addEventListener('click', enterOverview);
window.addEventListener('mc:reset', enterOverview);

// 窗口尺寸变化时重新适配当前模式 (桌面窗口可自由缩放)
let resizeT = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    if (mode === 'overview') fitOverview();
    else if (mode === 'character') fitCharacter();
    else fitChain();
  }, 150);
});

// ---------- 布局参数滑条 (左下角卡片, 实时生效) ----------
const sl = (id) => document.getElementById(id);
const sliders = [
  { id: "spacing", label: "节点间距", get: () => sim.p.COLLIDE_PAD, set: (v) => { sim.p.COLLIDE_PAD = v; } },
  { id: "repulsion", label: "斥力", get: () => sim.p.REPULSION / 60, set: (v) => { sim.p.REPULSION = 60 * v; } },
  { id: "linklen", label: "连线长度", get: () => sim.p.REST_MUL, set: (v) => { sim.p.REST_MUL = v; } },
  { id: "center", label: "向心力", get: () => sim.p.CENTER_K, set: (v) => { sim.p.CENTER_K = v; } },
];
const sliderMeta = {
  // 默认值取自 BASE_PARAMS (单一来源, 与 sim.p 初始值/Preset 保持一致)
  spacing: { min: 6, max: 48, step: 1, def: BASE_PARAMS.COLLIDE_PAD, fmt: (v) => v.toFixed(0) },
  repulsion: { min: 0.1, max: 6, step: 0.05, def: BASE_PARAMS.REPULSION / 60, fmt: (v) => v.toFixed(2) },
  linklen: { min: 0.4, max: 2.2, step: 0.02, def: BASE_PARAMS.REST_MUL, fmt: (v) => v.toFixed(2) },
  center: { min: 0.001, max: 0.012, step: 0.0002, def: BASE_PARAMS.CENTER_K, fmt: (v) => v.toFixed(4) },
};
for (const s of sliders) {
  const input = sl(`sl-${s.id}`);
  const val = sl(`v-${s.id}`);
  const m = sliderMeta[s.id];
  input.min = m.min; input.max = m.max; input.step = m.step;
  input.value = s.get();
  val.textContent = m.fmt(s.get());
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    s.set(v);
    val.textContent = m.fmt(v);
    // 请求确定性重解: 布局 = f(参数), 同参数同布局
    solveQueued = true;
  });
}
sl('s-reset').addEventListener('click', () => {
  Object.assign(sim.p, BASE_PARAMS);
  for (const s of sliders) {
    const input = sl(`sl-${s.id}`);
    const m = sliderMeta[s.id];
    input.value = m.def;
    sl(`v-${s.id}`).textContent = m.fmt(m.def);
  }
  solveQueued = true;
});

// ---------- 初始视图 ----------
setEdgesFor();
fitOverview();
// 入场动画结束 (~9.5s) 后重适配一次获得完美取景
setTimeout(() => { if (mode === 'overview') fitOverview(); }, (INTRO_S + 1.5) * 1000);
updateUI();

// ---------- 主循环 ----------
// rAF 为主驱动 (单链); 看门狗: rAF 被节流/停摆 (离屏页、节流环境) 时,
// 距上次运行超过 100ms 由 setInterval 直接驱动 (~20fps 保底), 不续期 rAF
let lastRun = 0;
let last = 0;
let frames = 0;
let dtSum = 0;
const dpr = Math.min(window.devicePixelRatio || 1, 2);

function run(now) {
  if (now - lastRun < 12) return;
  lastRun = now;
  frames++;
  let dt = (now - last) / 1000;
  last = now;
  dt = Math.min(dt, 0.1);
  dtSum += dt;

  if (mode === 'overview') {
    const tNow = now / 1000 - bootT;
    if (introBudget > 0) {
      // 启动绽放: 节点从中心由物理逐帧展开
      for (let i = 0; i < 2; i++) sim.step(0.12);
      introBudget -= 2;
      // 绽放期间相机跟随: 每隔 ~0.7s 重新取景, 镜头随图形展开逐渐拉远
      if (introBudget > 0 && tNow - lastIntroFit > 0.7) {
        lastIntroFit = tNow;
        fitOverview();
      }
      if (introBudget <= 0 && !introCanonicalized) {
        introCanonicalized = true;
        solveQueued = true; // 入场结束后规范化为确定性布局
      }
    } else if (solveQueued || solveJob) {
      // 确定性重解 (分块, 节流 ~120ms): 每帧推进一小块, 渲染不被阻塞
      if (solveQueued && !solveJob && performance.now() - lastSolveT > 120) {
        solveQueued = false;
        lastSolveT = performance.now();
        startSolve();
      }
      if (solveJob) solveStep();
    }
    if (layoutTarget) {
      // 临界阻尼弹簧追踪求解目标 (K=20, τ≈0.22s): 起步慢/中段滑/结尾柔;
      // 按 ≤16ms 子步长积分 + 每子步实体碰撞, 任何帧率下无帧间侵入
      const K = 20, C = 2 * Math.sqrt(K);
      const substeps = Math.max(1, Math.ceil(dt / 0.016));
      const h = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        // 1) 速度积分: 弹簧加速 + 粘性阻尼 + 滑行速度上限
        for (let i = 0; i < graph.nodes.length; i++) {
          const n = graph.nodes[i];
          n.vel.x += (layoutTarget[i].x - n.pos.x) * K * h;
          n.vel.y += (layoutTarget[i].y - n.pos.y) * K * h;
          const vd = Math.exp(-C * h);
          n.vel.x *= vd;
          n.vel.y *= vd;
          const vn2 = n.vel.x * n.vel.x + n.vel.y * n.vel.y;
          if (vn2 > 350 * 350) {
            const sc = 350 / Math.sqrt(vn2);
            n.vel.x *= sc; n.vel.y *= sc;
          }
        }
        // 2) 接触阻尼 (移动之前清零接近速度, 接触对不再侵入)
        contactDamp();
        // 3) 位置积分
        for (let i = 0; i < graph.nodes.length; i++) {
          graph.nodes[i].pos.x += graph.nodes[i].vel.x * h;
          graph.nodes[i].pos.y += graph.nodes[i].vel.y * h;
        }
        // 4) 兜底位置修正 (链式接触的残余)
        sim.collide();
      }
      // 帧末收敛清扫: 循环直到最差违规 < 1px (链式接触需要多遍收敛)
      for (let k = 0; k < 8; k++) {
        sim.collide();
        if (worstViolation(graph.nodes, sim.p.COLLIDE_PAD) < 1) break;
      }
      let maxD2 = 0, maxV2 = 0;
      for (let i = 0; i < graph.nodes.length; i++) {
        const n = graph.nodes[i];
        const dx = layoutTarget[i].x - n.pos.x, dy = layoutTarget[i].y - n.pos.y;
        maxD2 = Math.max(maxD2, dx * dx + dy * dy);
        maxV2 = Math.max(maxV2, n.vel.x * n.vel.x + n.vel.y * n.vel.y);
      }
      if (maxD2 < 1.5 * 1.5 && maxV2 < 0.5 * 0.5) {
        layoutTarget = null;
        for (const n of graph.nodes) n.vel.x = n.vel.y = 0;
      } else {
        // 停滞检测: 目标需要两节点互换位置时, 硬碰撞下会互顶死锁 (残余几十 px 不再减少)。
        // 进度 0.6s 无改善即收尾: 保留当前合法布局 (无重叠), 不再空转物理
        const maxD = Math.sqrt(maxD2);
        if (maxD < glideBest - 0.3) { glideBest = maxD; glideBestT = now; }
        else if (now - glideBestT > 600) {
          layoutTarget = null;
          for (const n of graph.nodes) n.vel.x = n.vel.y = 0;
        }
      }
    } else if (dragNode || dragRelax > 0) {
      // 拖拽活物理: 被拖节点强跟随目标 (帧同步平滑), 邻居被碰撞
      // 推开 (单次位移受限 -> 分几帧让位) 并沿弹簧传播
      if (dragNode) {
        const fk = 1 - Math.exp(-40 * dt); // τ≈25ms 强跟随, 帧同步
        dragNode.pos.x += (dragTarget.x - dragNode.pos.x) * fk;
        dragNode.pos.y += (dragTarget.y - dragNode.pos.y) * fk;
      }
      const prevCap = sim.p.COLLIDE_PUSH_CAP;
      sim.p.COLLIDE_PUSH_CAP = 3; // 活物理: 每 tick 最多推 3px, 平滑让位
      for (let i = 0; i < 5; i++) sim.step(0.08);
      sim.p.COLLIDE_PUSH_CAP = prevCap;
      if (!dragNode) dragRelax = Math.max(0, dragRelax - 5);
    }
    // 入场: 按年份依次浮现
    for (const n of graph.nodes) {
      if (n.opacityTarget === 0 && tNow >= n.appearAt) n.opacityTarget = 1;
    }
  } else {
    graph.ease(dt);
  }

  graph.fades(dt, hoverFocusSet);
  view.update(dt);

  // 渲染
  const vw = view.w, vh = view.h;
  if (canvas.style.width !== vw + "px") {
    canvas.style.width = vw + "px";
    canvas.style.height = vh + "px";
  }
  if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#1a1b26";
  ctx.fillRect(0, 0, vw, vh);
  ctx.translate(vw / 2, vh / 2);
  ctx.scale(view.s, view.s);
  ctx.translate(-view.x, -view.y);
  graph.draw(ctx, view, now / 1000, hoverNode, hoverFocusSet);
}

function frame(now) {
  run(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
setInterval(() => {
  if (performance.now() - lastRun > 100) run(performance.now());
}, 50);

// ---------- 调试 / QA 钩子 ----------
console.log('[MarvelCosmos] ready · mode=' + mode + ' · nodes=' + graph.nodes.length);

/** 可见节点盒与固定控件矩形相交的数量 (QA: 应为 0) */
function chromeOverlapCount() {
  const ch = chromeRects();
  const ext = { w: 0, h: 0 };
  let count = 0;
  for (const n of graph.nodes) {
    if (n.opacity <= 0.02) continue;
    graph.extent(n, ext);
    const p = view.toScreen(n.pos.x, n.pos.y);
    const hw = ext.w * view.s / 2, hh = ext.h * view.s / 2;
    if (ch.some(c => p.x - hw < c.x1 && p.x + hw > c.x0 && p.y - hh < c.y1 && p.y + hh > c.y0)) count++;
  }
  return count;
}

/** 可见电影卡片的最大屏幕宽度 (px) */
function maxCardWidth() {
  const ext = { w: 0, h: 0 };
  let w = 0;
  for (const n of graph.nodes) {
    if (n.role !== 'movie' || n.opacity <= 0.02) continue;
    graph.extent(n, ext);
    w = Math.max(w, ext.w * view.s);
  }
  return Math.round(w);
}

window.__app = {
  getMode: () => mode,
  getFocus: () => focusId,
  _sim: sim,
  _graph: graph,
  _view: view,
  enterCharacter,
  enterChain,
  enterOverview,
  jumpTo,
  openQuick,
  closeQuick,
  quick: () => ({
    open: !quickEl.hidden,
    sel: quickSel,
    hits: quickHits.map(h => `${h.kind}:${h.label}`),
    list: [...quickList.children].map(li => li.textContent),
  }),
  search: (q) => quickResults(q).map(it => `${it.kind}:${it.label}`),
  /** 节点 id -> 屏幕坐标 */
  projectNode: (id) => {
    const n = graph.byId.get(id);
    if (!n) return null;
    const p = view.toScreen(n.pos.x, n.pos.y);
    return { x: Math.round(p.x), y: Math.round(p.y), visible: n.opacity > 0.02 };
  },
  /** 屏幕坐标 -> 命中节点 id */
  pickAt: (x, y) => {
    const w = view.toWorld(x, y);
    const n = graph.pick(w.x, w.y);
    return n ? { id: n.id, role: n.role } : null;
  },
  stats: () => {
    const vis = graph.nodes.filter(n => n.opacity > 0.02);
    let r = 0;
    for (const n of vis) r = Math.max(r, Math.hypot(n.pos.x, n.pos.y));
    return {
      mode, focusId,
      visibleNodes: vis.length,
      bbox: Math.round(r * 10) / 10,
      minClear: (() => {
        let m = Infinity;
        const vis = graph.nodes.filter(n => n.opacity > 0.02);
        for (let i = 0; i < vis.length; i++) {
          for (let j = i + 1; j < vis.length; j++) {
            const d = Math.hypot(vis[i].pos.x - vis[j].pos.x, vis[i].pos.y - vis[j].pos.y);
            const c = d - (vis[i].radius || 0) - (vis[j].radius || 0);
            if (c < m) m = c;
          }
        }
        return m === Infinity ? 0 : Math.round(m * 10) / 10;
      })(),
      view: { x: Math.round(view.x), y: Math.round(view.y), s: Math.round(view.s * 100) / 100 },
      panelOpen: document.getElementById('panel').classList.contains('open'),
      hover: hoverNode ? hoverNode.id : null,
      hoverSetSize: hoverFocusSet ? hoverFocusSet.size : 0,
      budget: { intro: introBudget, solve: solveQueued, job: solveJob ? solveJob.stage : null, target: !!layoutTarget, drag: !!dragNode, relax: dragRelax },
      dimSample: hoverFocusSet
        ? graph.nodes.filter(n => !hoverFocusSet.has(n.id)).slice(0, 4).map(n => +n.drawDim.toFixed(2))
        : [],
      panelText: (document.querySelector('.p-inner')?.innerText || '').slice(0, 120),
      labels: graph.labelCount(),
      cardMax: maxCardWidth(),
      chromeOverlaps: chromeOverlapCount(),
      frames,
      dtSum: Math.round(dtSum * 100) / 100,
      errors: window.__errs.slice(),
    };
  },
};
