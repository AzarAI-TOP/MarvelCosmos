// 力导向布局离线调参 (2D): 用真实数据在 node 里模拟, 打印布局质量指标
// 用法: node tools/tune_layout.js
import { Sim } from '../js/layout.js';
import { MOVIES, CHARACTERS, seriesEdges, charEdges } from '../js/data.js';

const movieIdx = new Map(MOVIES.map((m, i) => [m.id, i]));
const charIdx = new Map(CHARACTERS.map((c, i) => [c.id, i + MOVIES.length]));
const N = MOVIES.length + CHARACTERS.length;

// 节点近似半径 (含出入度定标): 角色圆盘 / 电影盒半宽
const charDeg = new Map();
for (const m of MOVIES) for (const c of m.chars) charDeg.set(c, (charDeg.get(c) || 0) + 1);
function textW(s) {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x2e80 ? 11 : 6;
  return w;
}
const sfOf = (deg) => 0.75 + 0.55 * Math.log10(1 + deg);
const mBoxHalf = (i) => Math.max(50, textW(MOVIES[i].cn) + 24) / 2 * sfOf(MOVIES[i].chars.length);
const cR = (i) => 15 * sfOf(charDeg.get(CHARACTERS[i].id) || 1);
function radiusOf(i) {
  return i < MOVIES.length ? mBoxHalf(i) : cR(i - MOVIES.length);
}

function measure() {
  const nodes = Array.from({ length: N }, (_, i) => ({
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    radius: i < MOVIES.length
      ? Math.max(50, textW(MOVIES[i].cn) + 24) / 2 * sfOf(MOVIES[i].chars.length)
      : 15 * sfOf(charDeg.get(CHARACTERS[i - MOVIES.length].id) || 1),
  }));
  const sim = new Sim(nodes);
  // 自适应 rest: 与 app.js 一致 (按尺寸 + 间距)
  for (const [a, b] of seriesEdges()) {
    sim.addSpring(nodes[movieIdx.get(a)], nodes[movieIdx.get(b)],
      mBoxHalf(movieIdx.get(a)) + mBoxHalf(movieIdx.get(b)) + 64, 0.05);
  }
  for (const [a, b] of charEdges()) {
    sim.addSpring(nodes[movieIdx.get(a)], nodes[charIdx.get(b)],
      mBoxHalf(movieIdx.get(a)) + cR(charIdx.get(b) - MOVIES.length) + 55, 0.03);
  }
  sim.reset();
  sim.warm(700, 0.12);

  // 再跑 2 秒真实步长看稳定性
  for (let i = 0; i < 120; i++) sim.step(0.016 / 3);

  let bbox = 0, minClear = Infinity, sumD = 0, cnt = 0;
  for (let i = 0; i < N; i++) {
    bbox = Math.max(bbox, Math.hypot(nodes[i].pos.x, nodes[i].pos.y));
    for (let j = i + 1; j < N; j++) {
      const d = Math.hypot(nodes[i].pos.x - nodes[j].pos.x, nodes[i].pos.y - nodes[j].pos.y);
      const clear = d - radiusOf(i) - radiusOf(j); // 净间距 (扣除半径)
      if (clear < minClear) minClear = clear;
      sumD += d; cnt++;
    }
  }
  let connD = 0, connN = 0;
  for (const [a, b] of charEdges()) {
    const d = Math.hypot(
      nodes[movieIdx.get(a)].pos.x - nodes[charIdx.get(b)].pos.x,
      nodes[movieIdx.get(a)].pos.y - nodes[charIdx.get(b)].pos.y);
    connD += d; connN++;
  }
  return {
    bbox: +bbox.toFixed(1),
    minClear: +minClear.toFixed(1),
    avgD: +(sumD / cnt).toFixed(1),
    avgEdge: +(connD / connN).toFixed(1),
  };
}

console.log(JSON.stringify(measure(), null, 1));
