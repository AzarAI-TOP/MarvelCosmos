// ============================================================
// MarvelCosmos 应用编排: 模式状态机 / 相机 / 交互 / 主循环
// 模式: overview (力导向总览) | character (角色星状) | chain (系列时间线)
// ============================================================
import * as THREE from '../libs/three.module.js';
import {
  SERIES, MOVIES, CHARACTERS, seriesById, movieById, charById,
  moviesOfSeries, moviesOfChar, seriesEdges, charEdges,
} from './data.js';
import { initScene } from './scene.js';
import { OrbitControls } from './controls.js';
import { Sim } from './layout.js';
import { buildGraph } from './graph.js';
import { openCharacter, openMovie, closePanel } from './panel.js';

const CHAR_EDGE_COLOR = 0x3a4a68;   // 出演连线 (暗蓝, 加色混合)
const STAR_EDGE_COLOR = 0xff6b6b;   // 角色星状连线 (暖红)
const CHAIN_SPACING = 5.8;          // 时间线节点间距
const STAR_RADIUS = 7.2;            // 星状网络半径

const canvas = document.getElementById('c');
const hudStats = document.getElementById('hud-stats');
const focusChip = document.getElementById('focus-chip');
const resetBtn = document.getElementById('reset');
const tooltip = document.getElementById('tooltip');

const { renderer, scene, camera, stars } = initScene(canvas);
const graph = buildGraph(scene, camera, { SERIES, MOVIES, CHARACTERS, seriesById });

// ---------- 力导向物理 ----------
const sim = new Sim(graph.nodes);
for (const [a, b] of seriesEdges()) sim.addSpring(graph.byId.get(a), graph.byId.get(b), 5.8, 0.05);
for (const [a, b] of charEdges()) sim.addSpring(graph.byId.get(a), graph.byId.get(b), 7.2, 0.03);
sim.reset();
sim.warm(700, 0.12);

// 出入度定标: 连接数越多节点越大 (对数缩放, 幅度克制 0.82~1.32x)
// 角色出度 = 出演电影数, 电影入度 = 参演角色数; 不想要可把 sizeFactor 恒置 1
for (const n of graph.nodes) {
  const deg = n.role === "char" ? moviesOfChar(n.id).length : movieById[n.id].chars.length;
  n.sizeFactor = 0.82 + 0.34 * Math.log10(1 + deg);
}

// ---------- 相机 ----------
const controls = new OrbitControls(camera, canvas);

function fitDistance(radius) {
  const vFov = camera.fov * Math.PI / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  return (radius + 1.4) / Math.sin(Math.min(vFov, hFov) / 2);
}

function bboxRadius(nodes) {
  let r = 0;
  for (const n of nodes) {
    const l = n.pos.length();
    if (l > r) r = l;
  }
  return Math.max(r, 4);
}

// ---------- 模式 ----------
let mode = 'overview';
let focusId = null;
const undoStack = []; // 历史栈: {mode, focusId}, 点击同一节点时弹栈平滑返回

function setSeriesPairColors() {
  return seriesEdges().map(([a, b]) => {
    const col = new THREE.Color(seriesById[movieById[a].series].color).multiplyScalar(0.75);
    return [a, b, `rgb(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)})`];
  });
}

function setEdgesFor() {
  if (mode === 'overview') {
    graph.setSeriesPairs(setSeriesPairColors());
    graph.setCharPairs(charEdges().map(([a, b]) => [a, b, CHAR_EDGE_COLOR]));
  } else if (mode === 'character') {
    graph.setSeriesPairs([]);
    graph.setCharPairs(moviesOfChar(focusId).map(m => [focusId, m.id, STAR_EDGE_COLOR]));
  } else {
    const ms = moviesOfSeries(movieById[focusId].series);
    const col = seriesById[movieById[focusId].series].color;
    graph.setSeriesPairs(ms.slice(1).map((mv, i) => [ms[i].id, mv.id, col]));
    graph.setCharPairs([]);
  }
}

function computeTargets() {
  if (mode === 'character') {
    const cNode = graph.byId.get(focusId);
    const ms = moviesOfChar(focusId);
    cNode.target.set(0, 0, 0);
    cNode.opacityTarget = 1;
    const set = new Set(ms.map(m => m.id));
    ms.forEach((m, i) => {
      const n = graph.byId.get(m.id);
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / ms.length;
      n.target.set(Math.cos(a) * STAR_RADIUS, Math.sin(a * 2.4) * 0.7, Math.sin(a) * STAR_RADIUS);
      n.opacityTarget = 1;
    });
    for (const n of graph.nodes) {
      if (!set.has(n.id) && n.id !== focusId) n.opacityTarget = 0;
      n.scaleMul = n.id === focusId ? 1.55 : 1;  // 聚焦角色放大
    }
  } else if (mode === 'chain') {
    const ms = moviesOfSeries(movieById[focusId].series);
    const set = new Set(ms.map(m => m.id));
    const n0 = (ms.length - 1) / 2;
    ms.forEach((mv, i) => {
      const n = graph.byId.get(mv.id);
      n.target.set((i - n0) * CHAIN_SPACING, 0, 0);
      n.opacityTarget = 1;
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
}

function updateUI() {
  hudStats.textContent = `${MOVIES.length} 部电影 · ${SERIES.length} 个系列 · ${CHARACTERS.length} 位角色`;
  if (mode === 'character') {
    const c = charById[focusId];
    focusChip.hidden = false;
    focusChip.textContent = `${c.cn} · 出演星状网络 (${moviesOfChar(focusId).length} 部)`;
    resetBtn.hidden = false;
  } else if (mode === 'chain') {
    const m = movieById[focusId];
    focusChip.hidden = false;
    focusChip.textContent = `${m.cn} · ${seriesById[m.series].name}系列时间线`;
    resetBtn.hidden = false;
  } else {
    focusChip.hidden = true;
    resetBtn.hidden = true;
  }
}

// ---------- 模式切换 ----------
function enterCharacter(id, fromUndo = false) {
  if (!fromUndo) undoStack.push({ mode, focusId });
  mode = 'character';
  focusId = id;
  // 星状环在 xz 平面, 恢复标准俯视角观察
  controls._th = 0.9;
  controls._ph = 1.15;
  computeTargets();
  setEdgesFor();
  graph.highlight(graph.byId.get(id), 'char');
  controls.focus(new THREE.Vector3(0, 0, 0), fitDistance(STAR_RADIUS + 1.6), 1.05);
  openCharacter(charById[id], { onMovieClick: enterChain });
  updateUI();
}

function enterChain(id, fromUndo = false) {
  if (!fromUndo) undoStack.push({ mode, focusId });
  mode = 'chain';
  focusId = id;
  const ms = moviesOfSeries(movieById[id].series);
  const halfLen = ((ms.length - 1) / 2) * CHAIN_SPACING + 1.3;
  computeTargets();
  setEdgesFor();
  graph.highlight(graph.byId.get(id), 'movie');
  // 1D 链: 相机转正对链的方向, 时间线在屏幕上水平展开
  controls._th = Math.PI / 2;
  controls._ph = 1.38;
  // 按水平方向适配 (垂直只需容纳节点与标签)
  const vFov = camera.fov * Math.PI / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const dh = (halfLen + 1.4) / Math.sin(hFov / 2);
  const dv = 6.5 / Math.sin(vFov / 2);
  const target = graph.byId.get(id).target.clone();
  controls.focus(target, Math.max(dh, dv), 1.05);
  openMovie(movieById[id], { onCharClick: enterCharacter });
  updateUI();
}

/** 点击同一节点: 弹栈平滑返回上一层状态 */
function undoFocus() {
  const prev = undoStack.pop();
  if (!prev || prev.mode === 'overview') enterOverview();
  else if (prev.mode === 'character') enterCharacter(prev.focusId, true);
  else enterChain(prev.focusId, true);
}

function enterOverview() {
  undoStack.length = 0;
  mode = 'overview';
  focusId = null;
  computeTargets();
  setEdgesFor();
  graph.clearHighlight();
  const r = bboxRadius(graph.nodes);
  controls.focus(new THREE.Vector3(0, 0, 0), fitDistance(r), 1.0);
  closePanel();
  updateUI();
}

// ---------- 交互 ----------
let downMoved = 0;
canvas.addEventListener('pointerdown', () => { downMoved = 0; });
canvas.addEventListener('pointermove', (e) => {
  if (controls._dragging) {
    downMoved += 1;
    return;
  }
  // 悬停拾取 -> 提示
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const node = graph.pick(camera, ndc);
  if (node) {
    canvas.style.cursor = 'pointer';
    tooltip.hidden = false;
    tooltip.textContent = node.role === 'char'
      ? `${node.data.cn} · 角色`
      : `${node.data.cn} (${node.data.year}) · ${seriesById[node.data.series].name}系列`;
    if (node.id === focusId && mode !== 'overview') {
      tooltip.textContent += ' · 再次点击返回';
    }
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY - 16}px`;
  } else {
    canvas.style.cursor = mode !== 'overview' ? 'zoom-out' : 'grab';
    tooltip.hidden = true;
  }
});
canvas.addEventListener('pointerleave', () => { tooltip.hidden = true; });

canvas.addEventListener('pointerup', (e) => {
  if (downMoved > 6 || e.button === 2) return;
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const node = graph.pick(camera, ndc);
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

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mode !== 'overview') enterOverview();
});
resetBtn.addEventListener('click', enterOverview);
window.addEventListener('mc:reset', enterOverview);

// ---------- 初始视图 ----------
setEdgesFor();
const r0 = bboxRadius(graph.nodes);
controls.target.set(0, 0, 0);
controls.radius = controls._r = Math.max(fitDistance(r0), 30);
controls._ph = 1.12;
updateUI();

// ---------- 主循环 ----------
// rAF 为主驱动; 看门狗: 若 rAF 被节流/停摆 (离屏页、节流环境),
// 距上次循环超过 100ms 时由 setInterval 接管驱动 (~20fps 保底)
let lastRun = 0;
let last = 0;
let frames = 0;
let dtSum = 0;
function loop(now) {
  if (now - lastRun < 12) { requestAnimationFrame(loop); return; }
  lastRun = now;
  frames++;
  let dt = (now - last) / 1000;
  last = now;
  dt = Math.min(dt, 0.1);
  dtSum += dt;

  if (mode === 'overview') {
    const h = dt / 3;
    for (let i = 0; i < 3; i++) sim.step(h);
  } else {
    graph.ease(dt);
  }

  graph.update(dt, now / 1000);
  controls.update(dt);
  stars.rotation.y += dt * 0.006;
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
setInterval(() => {
  if (performance.now() - lastRun > 100) loop(performance.now());
}, 50);

// ---------- 调试 / QA 钩子 ----------
console.log('[MarvelCosmos] ready · mode=' + mode + ' · nodes=' + graph.nodes.length);
window.__errs = [];
window.addEventListener('error', (e) => window.__errs.push(`ERR: ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => window.__errs.push(`REJ: ${e.reason}`));

window.__app = {
  getMode: () => mode,
  getFocus: () => focusId,
  enterCharacter,
  enterChain,
  enterOverview,
  /** 节点 id -> 屏幕坐标 (点击测试用) */
  projectNode: (id) => {
    const n = graph.byId.get(id);
    if (!n) return null;
    const v = n.pos.clone().project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round((v.x + 1) / 2 * rect.width),
      y: Math.round((1 - v.y) / 2 * rect.height),
      visible: n.mesh.visible,
    };
  },
  /** 屏幕坐标 -> 命中节点 id */
  pickAt: (x, y) => {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1
    );
    const n = graph.pick(camera, ndc);
    return n ? { id: n.id, role: n.role } : null;
  },
  stats: () => ({
    mode, focusId,
    visibleNodes: graph.nodes.filter(n => n.mesh.visible).length,
    bbox: bboxRadius(graph.nodes.filter(n => n.mesh.visible)),
    camera: camera.position.toArray().map(v => Math.round(v * 10) / 10),
    radius: Math.round(controls.radius * 10) / 10,
    cam: {
      th: Math.round(controls._th * 100) / 100,
      theta: Math.round(controls.theta * 100) / 100,
      ph: Math.round(controls._ph * 100) / 100,
      phi: Math.round(controls.phi * 100) / 100,
      tween: !!controls.tween,
    },
    panelOpen: document.getElementById('panel').classList.contains('open'),
    panelText: (inner0() || '').slice(0, 120),
    frames,
    dtSum: Math.round(dtSum * 100) / 100,
    errors: window.__errs.slice(),
  }),
};
function inner0() {
  return document.querySelector('.p-inner') ? document.querySelector('.p-inner').innerText : '';
}
