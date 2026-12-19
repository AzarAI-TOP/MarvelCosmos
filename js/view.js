// ============================================================
// 2D 视图 (相机): 世界坐标 <-> 屏幕坐标 + 平移缩放 + 平滑过渡
// 世界坐标即画布像素 (scale=1), 屏幕中心对应世界点 (x, y)
// ============================================================

const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.x = 0; this.y = 0; this.s = 1;          // 当前
    this._tx = 0; this._ty = 0; this._ts = 1;    // 目标
    this.tween = null;
    this.MIN_S = 0.12;
    this.MAX_S = 2.2;
  }

  get w() { return window.innerWidth || 1; }
  get h() { return window.innerHeight || 1; }

  toScreen(wx, wy, out = {}) {
    out.x = (wx - this.x) * this.s + this.w / 2;
    out.y = (wy - this.y) * this.s + this.h / 2;
    return out;
  }

  toWorld(sx, sy, out = {}) {
    out.x = (sx - this.w / 2) / this.s + this.x;
    out.y = (sy - this.h / 2) / this.s + this.y;
    return out;
  }

  clampS(s) {
    return Math.min(this.MAX_S, Math.max(this.MIN_S, s));
  }

  /** 立即设置 (初始视图) */
  set(x, y, s) {
    this.x = this._tx = x;
    this.y = this._ty = y;
    this.s = this._ts = this.clampS(s);
    this.tween = null;
  }

  /** 平滑过渡到目标 (world 中心 + scale) */
  focus(x, y, s, dur = 0.9) {
    this._tx = x; this._ty = y; this._ts = this.clampS(s);
    this.tween = { t: 0, dur, fx: this.x, fy: this.y, fs: this.s };
  }

  /** 适配世界包围盒 (带 padding), 平滑过渡; availW = 可用宽度 (默认整窗) */
  fitBounds(x0, y0, x1, y1, pad = 0, dur = 0.9, availW = this.w) {
    const bw = Math.max(x1 - x0, 1);
    const bh = Math.max(y1 - y0, 1);
    const s = this.clampS(Math.min(availW / (bw + pad * 2), this.h / (bh + pad * 2)));
    this.focus((x0 + x1) / 2, (y0 + y1) / 2, s, dur);
  }

  /** 以屏幕上某点为锚缩放 (滚轮) */
  zoomAt(sx, sy, factor) {
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(factor)) return;
    const wpt = this.toWorld(sx, sy);
    this.s = this._ts = this.clampS(this.s * factor);
    this.tween = null;
    this.x = this._tx = wpt.x - (sx - this.w / 2) / this.s;
    this.y = this._ty = wpt.y - (sy - this.h / 2) / this.s;
  }

  /** 按屏幕像素平移 (拖拽) */
  panBy(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.x -= dx / this.s;
    this.y -= dy / this.s;
    this._tx = this.x; this._ty = this.y;
  }

  update(dt) {
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt;
      const k = ease(Math.min(1, tw.t / tw.dur));
      this.x = tw.fx + (this._tx - tw.fx) * k;
      this.y = tw.fy + (this._ty - tw.fy) * k;
      this.s = tw.fs + (this._ts - tw.fs) * k;
      if (tw.t >= tw.dur) this.tween = null;
    } else {
      const k = 1 - Math.exp(-6 * dt);
      this.x += (this._tx - this.x) * k;
      this.y += (this._ty - this.y) * k;
      this.s += (this._ts - this.s) * k;
    }
  }
}
