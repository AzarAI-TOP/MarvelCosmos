// ============================================================
// 2D 力导向布局 — 手写物理模拟 (O(n²) 斥力 + 弹簧 + 向心引力)
// 104 个节点全对计算, 零依赖; 坐标单位为像素 (z 恒为 0)
// 确定性: 固定种子 PRNG, 同一参数必定得到同一布局 (滑条目标确定性的基础)
// params 可运行时修改 (左下角滑条实时调参)
// ============================================================

/** mulberry32 种子随机数 (确定性求解用) */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 基准参数 (滑条默认值对应的实际数值)
export const BASE_PARAMS = {
  REPULSION: 60,       // 斥力常数 F = k / d (1/r 衰减, 全程与弹簧同量级;
                       // 1/d² 在均衡距离上比弹簧弱 10 倍以上, 滑条形同虚设)
  REPULSION_CAP: 4,    // 单对斥力上限, 防止爆炸
  CENTER_K: 0.006,     // 向心引力系数
  DAMPING: 0.9,        // 每次迭代的速度衰减
  MAX_SPEED: 12,       // 速度上限 (px/迭代)
  COLLIDE_PUSH_CAP: Infinity, // 碰撞单次位移上限 (px/节点/遍; Infinity=即时全推)
  COLLIDE_PAD: 16,     // 碰撞最小净间距 (px, 节点间距滑条)
  REST_MUL: 1,         // 弹簧静止长度倍率
  K_MUL: 1,            // 弹簧强度倍率
};

export class Sim {
  constructor(nodes, params = {}, seed = 1) {
    this.nodes = nodes;
    this.p = { ...BASE_PARAMS, ...params };
    this.springs = []; // {a, b, rest, k}
    this.rand = mulberry32(seed);
  }

  addSpring(a, b, rest, k) {
    this.springs.push({ a, b, rest, k });
  }

  /** 重置随机流: 同一种子下求解过程完全可复现 */
  reseed(seed) {
    this.rand = mulberry32(seed);
  }

  reset(spread = 120) {
    for (const n of this.nodes) {
      n.pos.x = (this.rand() - 0.5) * spread;
      n.pos.y = (this.rand() - 0.5) * spread;
      n.pos.z = 0;
      n.vel.x = n.vel.y = n.vel.z = 0;
    }
  }

  /** 预热: 一次性跑 N 轮, 让初始布局快速收敛 */
  warm(iterations = 400, h = 0.3) {
    for (let i = 0; i < iterations; i++) this.step(h);
  }

  step(h) {
    const ns = this.nodes, n = ns.length;
    const p = this.p;

    // 斥力 + 向心引力
    for (let i = 0; i < n; i++) {
      const a = ns[i];
      for (let j = i + 1; j < n; j++) {
        const b = ns[j];
        let dx = a.pos.x - b.pos.x;
        let dy = a.pos.y - b.pos.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.09) { d2 = 0.09; dx = this.rand() - 0.5; dy = this.rand() - 0.5; }
        const d = Math.sqrt(d2);
        const f = Math.min(p.REPULSION / d, p.REPULSION_CAP) / d;
        const fx = dx * f, fy = dy * f;
        a.vel.x += fx * h; a.vel.y += fy * h;
        b.vel.x -= fx * h; b.vel.y -= fy * h;
      }
      a.vel.x -= a.pos.x * p.CENTER_K * h;
      a.vel.y -= a.pos.y * p.CENTER_K * h;
    }

    // 弹簧
    for (const s of this.springs) {
      const a = s.a, b = s.b;
      const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      const f = s.k * p.K_MUL * (d - s.rest * p.REST_MUL);
      const fx = (dx / d) * f * h, fy = (dy / d) * f * h;
      a.vel.x += fx; a.vel.y += fy;
      b.vel.x -= fx; b.vel.y -= fy;
    }

    // 积分
    for (const nd of ns) {
      if (nd.pinned) { nd.vel.x = nd.vel.y = 0; continue; }
      const sp2 = nd.vel.x * nd.vel.x + nd.vel.y * nd.vel.y;
      if (sp2 > p.MAX_SPEED * p.MAX_SPEED) {
        const s = p.MAX_SPEED / Math.sqrt(sp2);
        nd.vel.x *= s; nd.vel.y *= s;
      }
      nd.vel.x *= p.DAMPING; nd.vel.y *= p.DAMPING;
      nd.pos.x += nd.vel.x * h;
      nd.pos.y += nd.vel.y * h;
    }

    // 碰撞分离 (直接位移, d3-collide 风格): 枢纽节点的弹簧网拉力远超
    // 单对斥力, 必须每步直接把重叠对推开才能保证净间距
    // 注意: 顺序单遍会让后处理的对重新压回先前的对, 求解后应多跑几遍
    this.collide();
  }

  /** 单遍碰撞分离 (可重入, 求解收尾时多跑几遍消除残余重叠) */
  collide() {
    const ns = this.nodes, n = ns.length;
    const pad = this.p.COLLIDE_PAD;
    // 单次位移上限 (活物理时用于平滑让位, 离线求解为 Infinity)
    const cap = this.p.COLLIDE_PUSH_CAP || Infinity;
    for (let i = 0; i < n; i++) {
      const a = ns[i];
      for (let j = i + 1; j < n; j++) {
        const b = ns[j];
        const dx = a.pos.x - b.pos.x;
        const dy = a.pos.y - b.pos.y;
        const minD = (a.radius || 0) + (b.radius || 0) + pad;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 1e-12) continue; // 平方比较剪枝, 只对重叠对开方
        const d = Math.sqrt(d2);
        const push = (minD - d) / 2;
        const ux = dx / d, uy = dy / d;
        const wa = a.pinned ? 0 : 1, wb = b.pinned ? 0 : 1;
        const wsum = wa + wb || 1;
        let ma = (push * wa * 2) / wsum;
        let mb = (push * wb * 2) / wsum;
        if (ma > cap) ma = cap;
        if (mb > cap) mb = cap;
        a.pos.x += ux * ma;
        a.pos.y += uy * ma;
        b.pos.x -= ux * mb;
        b.pos.y -= uy * mb;
      }
    }
  }
}
