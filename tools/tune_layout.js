// 力导向布局离线调参: 用真实数据在 node 里模拟, 打印布局质量指标
// 用法: node tools/tune_layout.js
import * as THREE from '../libs/three.module.js';
import { Sim } from '../js/layout.js';
import { MOVIES, CHARACTERS, seriesEdges, charEdges } from '../js/data.js';

const movieIdx = new Map(MOVIES.map((m, i) => [m.id, i]));
const charIdx = new Map(CHARACTERS.map((c, i) => [c.id, i + MOVIES.length]));
const N = MOVIES.length + CHARACTERS.length;

function measure() {
  const nodes = Array.from({ length: N }, () => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
  }));
  const sim = new Sim(nodes);
  for (const [a, b] of seriesEdges()) sim.addSpring(nodes[movieIdx.get(a)], nodes[movieIdx.get(b)], 4.4, 0.05);
  for (const [a, b] of charEdges()) sim.addSpring(nodes[movieIdx.get(a)], nodes[charIdx.get(b)], 5.4, 0.03);
  sim.reset();
  sim.warm(700, 0.12);

  // 再跑 2 秒真实步长看稳定性
  for (let i = 0; i < 120; i++) sim.step(0.016 / 3);

  let bbox = 0, minD = Infinity, sumD = 0, cnt = 0;
  for (let i = 0; i < N; i++) {
    bbox = Math.max(bbox, nodes[i].pos.length());
    for (let j = i + 1; j < N; j++) {
      const d = nodes[i].pos.distanceTo(nodes[j].pos);
      if (d < minD) minD = d;
      sumD += d; cnt++;
    }
  }
  // 连通节点平均距离
  let connD = 0, connN = 0;
  for (const [a, b] of charEdges()) {
    connD += nodes[movieIdx.get(a)].pos.distanceTo(nodes[charIdx.get(b)].pos);
    connN++;
  }
  return { bbox: bbox.toFixed(1), minD: minD.toFixed(2), avgD: (sumD / cnt).toFixed(1), avgEdge: (connD / connN).toFixed(1) };
}

console.log(JSON.stringify(measure(), null, 1));
