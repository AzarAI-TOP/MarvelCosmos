// ============================================================
// 自研轨道相机: 旋转 / 缩放 / 平移 + 阻尼 + 聚焦补间
// (替代 OrbitControls, 免去 three/addons 依赖, 约 150 行)
// ============================================================
import * as THREE from '../libs/three.module.js';

const MIN_RADIUS = 3.5;
const MAX_RADIUS = 150;
const PHI_MIN = 0.08;
const PHI_MAX = Math.PI - 0.08;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class OrbitControls {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.enabled = true;

    this.target = new THREE.Vector3(0, 0, 0);   // 当前值
    this.radius = 32;                            // 当前值
    this.theta = 0.9;                            // 方位角
    this.phi = 1.15;                             // 极角

    this._t = this.target.clone();               // 目标值
    this._r = this.radius;
    this._th = this.theta;
    this._ph = this.phi;

    this.tween = null; // {t, dur, fromPos, toPos, fromR, toR}
    this._dragging = false;
    this._panning = false;
    this._px = 0; this._py = 0;
    this._moved = 0;

    this._bind();
    this._sync();
  }

  _bind() {
    const d = this.dom;
    d.addEventListener('pointerdown', e => this._onDown(e));
    d.addEventListener('pointermove', e => this._onMove(e));
    d.addEventListener('pointerup', e => this._onUp(e));
    d.addEventListener('pointercancel', e => this._onUp(e));
    d.addEventListener('wheel', e => this._onWheel(e), { passive: false });
    d.addEventListener('contextmenu', e => e.preventDefault());
    d.style.touchAction = 'none';
  }

  _onDown(e) {
    if (!this.enabled || this.tween) return;
    this._dragging = true;
    this._panning = e.button === 2 || (e.button === 0 && e.shiftKey);
    this._px = e.clientX; this._py = e.clientY;
    this._moved = 0;
    try { this.dom.setPointerCapture(e.pointerId); } catch { /* 合成事件无活动指针 */ }
  }

  _onMove(e) {
    if (!this._dragging) return;
    const dx = e.clientX - this._px, dy = e.clientY - this._py;
    this._px = e.clientX; this._py = e.clientY;
    this._moved += Math.abs(dx) + Math.abs(dy);
    if (this._panning) {
      // 平移: 目标点沿屏幕右/上方向移动
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
      const k = this._r * 0.0016;
      this._t.addScaledVector(right, -dx * k);
      this._t.addScaledVector(up, dy * k);
    } else {
      this._th -= dx * 0.005;
      this._ph -= dy * 0.005;
      this._ph = Math.max(PHI_MIN, Math.min(PHI_MAX, this._ph));
    }
  }

  _onUp(e) {
    if (this._dragging) {
      this._dragging = false;
      try { this.dom.releasePointerCapture(e.pointerId); } catch { /* 同上 */ }
    }
  }

  _onWheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    this._r *= Math.exp(e.deltaY * 0.0011);
    this._r = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, this._r));
  }

  /** 平滑聚焦到某点, 相机半径过渡到 radius, 期间禁用交互 */
  focus(pos, radius, dur = 1.05) {
    this.tween = {
      t: 0, dur,
      fromPos: this.target.clone(), toPos: pos.clone(),
      fromR: this.radius, toR: Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, radius)),
    };
    this.enabled = false;
  }

  /** 是否正在补间 */
  get animating() { return !!this.tween; }

  update(dt) {
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt;
      let k = easeInOutCubic(Math.min(1, tw.t / tw.dur));
      this.target.lerpVectors(tw.fromPos, tw.toPos, k);
      this.radius = tw.fromR + (tw.toR - tw.fromR) * k;
      this._t.copy(this.target);
      this._r = this.radius;
      if (tw.t >= tw.dur) { this.tween = null; this.enabled = true; }
    } else {
      // 指数平滑 (帧率无关)
      const k = 1 - Math.exp(-9 * dt);
      this.target.lerp(this._t, k);
      this.radius += (this._r - this.radius) * k;
      this.theta += (this._th - this.theta) * k;
      this.phi += (this._ph - this.phi) * k;
    }
    this._sync();
  }

  _sync() {
    const sp = new THREE.Spherical(this.radius, this.phi, this.theta);
    this.camera.position.setFromSpherical(sp).add(this.target);
    this.camera.lookAt(this.target);
  }
}
