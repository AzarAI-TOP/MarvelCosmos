// ============================================================
// 3D 力导向布局 — 手写物理模拟 (O(n²) 斥力 + 弹簧 + 向心引力)
// 仅 76 个节点, 直接全对计算, 零依赖
// ============================================================

const REPULSION = 0.8;      // 库仑斥力常数 (F = k / d²)
const REPULSION_CAP = 4;    // 单对斥力上限, 防止爆炸
const CENTER_K = 0.008;     // 向心引力系数
const DAMPING = 0.9;        // 每次迭代的速度衰减
const MAX_SPEED = 0.9;      // 速度上限

export class Sim {
  constructor(nodes) {
    this.nodes = nodes;
    this.springs = []; // {a, b, rest, k}
  }

  addSpring(a, b, rest, k) {
    this.springs.push({ a, b, rest, k });
  }

  reset() {
    for (const n of this.nodes) {
      n.pos.set(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10
      );
      n.vel.set(0, 0, 0);
    }
  }

  /** 预热: 一次性跑 N 轮, 让初始布局快速收敛 */
  warm(iterations = 400, h = 0.3) {
    for (let i = 0; i < iterations; i++) this.step(h);
  }

  step(h) {
    const ns = this.nodes, n = ns.length;

    // 斥力 + 向心引力
    for (let i = 0; i < n; i++) {
      const a = ns[i];
      for (let j = i + 1; j < n; j++) {
        const b = ns[j];
        let dx = a.pos.x - b.pos.x;
        let dy = a.pos.y - b.pos.y;
        let dz = a.pos.z - b.pos.z;
        let d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.09) { d2 = 0.09; dx = Math.random() - 0.5; dy = Math.random() - 0.5; dz = Math.random() - 0.5; }
        const d = Math.sqrt(d2);
        const f = Math.min(REPULSION / d2, REPULSION_CAP) / d;
        const fx = dx * f, fy = dy * f, fz = dz * f;
        a.vel.x += fx * h; a.vel.y += fy * h; a.vel.z += fz * h;
        b.vel.x -= fx * h; b.vel.y -= fy * h; b.vel.z -= fz * h;
      }
      a.vel.x -= a.pos.x * CENTER_K * h;
      a.vel.y -= a.pos.y * CENTER_K * h;
      a.vel.z -= a.pos.z * CENTER_K * h;
    }

    // 弹簧
    for (const s of this.springs) {
      const a = s.a, b = s.b;
      const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, dz = b.pos.z - a.pos.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const f = s.k * (d - s.rest);
      const fx = (dx / d) * f * h, fy = (dy / d) * f * h, fz = (dz / d) * f * h;
      a.vel.x += fx; a.vel.y += fy; a.vel.z += fz;
      b.vel.x -= fx; b.vel.y -= fy; b.vel.z -= fz;
    }

    // 积分
    for (const nd of ns) {
      const sp2 = nd.vel.x * nd.vel.x + nd.vel.y * nd.vel.y + nd.vel.z * nd.vel.z;
      if (sp2 > MAX_SPEED * MAX_SPEED) {
        const s = MAX_SPEED / Math.sqrt(sp2);
        nd.vel.x *= s; nd.vel.y *= s; nd.vel.z *= s;
      }
      nd.vel.x *= DAMPING; nd.vel.y *= DAMPING; nd.vel.z *= DAMPING;
      nd.pos.x += nd.vel.x * h;
      nd.pos.y += nd.vel.y * h;
      nd.pos.z += nd.vel.z * h;
    }
  }
}
