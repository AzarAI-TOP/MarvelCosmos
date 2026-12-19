// ============================================================
// 2D 图谱绘制: 角色圆形头像盘 / 电影圆角矩形(内嵌片名)
// + 系列时间线与出演连线 + 聚焦高亮 (Obsidian Graph 风格)
// 优化: 头像盘一次性预渲染为离屏 canvas, 每帧仅 drawImage
// ============================================================

const RING_COLORS = ["#7aa2f7", "#bb9af7", "#7dcfff", "#73daca", "#9ece6a", "#e0af68", "#ff9e64", "#f7768e"];
const CHAR_R = 15;          // 角色头像盘基准半径 (px, scale=1)
const BOX_H = 30;           // 电影盒基准高度
const BOX_R = 8;            // 圆角
const BOX_PAD_X = 14;       // 盒内文字左右留白
const FONT_FAMILY = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';

const _fontCache = new Map();

// ---------- 头像盘预渲染 ----------
/**
 * 圆形头像: 照片 cover 裁剪 + 描边; 取景偏上 (头部优先); 缺图时渐变底色 + 首字
 */
function makeAvatar(name, imgSrc, ringColor) {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  const R = S / 2 - 3;

  const ring = () => {
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, R, 0, Math.PI * 2);
    ctx.stroke();
  };

  const fallback = () => {
    const g = ctx.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, R);
    g.addColorStop(0, ringColor);
    g.addColorStop(1, "#16161e");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = "rgba(192,202,245,0.95)";
    ctx.font = `bold 52px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name[0], S / 2, S / 2 + 3);
    ring();
  };

  const photo = (img) => {
    ctx.clearRect(0, 0, S, S);
    const s = Math.max(S / img.width, S / img.height);
    const w = img.width * s, h = img.height * s;
    const dx = (S - w) / 2;
    const dy = h > S ? (S - h) * 0.3 : (S - h) * 0.42;
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, dx, dy, w, h);
    ctx.restore();
    ring();
  };

  fallback();
  if (imgSrc) {
    const img = new Image();
    img.onload = () => photo(img);
    img.src = imgSrc;
  }
  return c;
}

// ============================================================
export function buildGraph2d(data) {
  const { CHARACTERS, MOVIES, seriesById } = data;
  const nodes = [];
  const byId = new Map();

  // ---- 角色 ----
  CHARACTERS.forEach((c, i) => {
    const ringCol = RING_COLORS[i % RING_COLORS.length];
    nodes.push({
      id: c.id, role: "char", data: c,
      avatar: makeAvatar(c.cn, c.img, ringCol),
      baseR: CHAR_R,
      label: c.cn,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      target: { x: 0, y: 0 },
      opacity: 1, opacityTarget: 1,
      sizeFactor: 1, scaleMul: 1, scaleCur: 1,
      pinned: false,
    });
    byId.set(c.id, nodes[nodes.length - 1]);
  });

  // ---- 电影 (圆角矩形 + 片名) ----
  MOVIES.forEach((m) => {
    const probe = document.createElement("canvas").getContext("2d");
    probe.font = `500 13px ${FONT_FAMILY}`;
    const w0 = Math.max(58, Math.ceil(probe.measureText(m.cn).width) + BOX_PAD_X * 2);
    nodes.push({
      id: m.id, role: "movie", data: m,
      w0, h0: BOX_H,
      seriesColor: seriesById[m.series].color,
      label: m.cn,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      target: { x: 0, y: 0 },
      opacity: 1, opacityTarget: 1,
      sizeFactor: 1, scaleMul: 1, scaleCur: 1,
      pinned: false,
    });
    byId.set(m.id, nodes[nodes.length - 1]);
  });

  // ---- 连线 (两套: 系列时间线 / 出演) ----
  let seriesPairs = []; // [idA, idB, color]
  let charPairs = [];
  let seriesAlpha = 1, charAlpha = 1;
  let focused = null, focusedKind = null;

  function nodeW(n) { return n.role === "char" ? 0 : n.w0; }
  function nodeH(n) { return n.role === "char" ? 0 : n.h0; }
  function nodeR(n) { return n.baseR * (n.sizeFactor || 1) * n.scaleCur; }

  function drawEdgesPer(ctx, pairs, width, alpha, view) {
    if (!pairs.length || alpha <= 0.01) return;
    ctx.lineWidth = width / view.s; // 线宽保持屏幕像素恒定
    for (const [aId, bId, color] of pairs) {
      const a = byId.get(aId), b = byId.get(bId);
      if (!a || !b || a.drawDim <= 0.02 || b.drawDim <= 0.02) continue;
      ctx.globalAlpha = alpha * Math.min(a.drawDim, b.drawDim);
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.pos.x, a.pos.y);
      ctx.lineTo(b.pos.x, b.pos.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawMovie(ctx, n, t, view, hoverNode) {
    const sf = (n.sizeFactor || 1) * n.scaleCur;
    const w = n.w0 * sf, h = n.h0 * sf;
    const x = n.pos.x, y = n.pos.y;
    const isFocused = focused === n;
    const isHover = hoverNode === n && !isFocused;

    ctx.globalAlpha = n.drawDim;
    ctx.fillStyle = "#1f2335";
    ctx.strokeStyle = isFocused ? "#c0caf5" : isHover ? "#c0caf5" : n.seriesColor;
    ctx.lineWidth = (isFocused ? 2.6 : isHover ? 2.2 : 1.5) / view.s;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, BOX_R);
    ctx.fill();
    ctx.stroke();

    const fs = Math.max(11, Math.round(13 * sf));
    const fk = fs + ":" + Math.round(w);
    let font = _fontCache.get(fk);
    if (!font) {
      font = `500 ${fs}px ${FONT_FAMILY}`;
      _fontCache.set(fk, font);
    }
    ctx.font = font;
    ctx.fillStyle = "#c0caf5";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(n.label, x, y + 0.5);
    // 悬停高亮环
    if (isHover) {
      ctx.strokeStyle = "rgba(122,162,247,0.75)";
      ctx.lineWidth = 1.8 / view.s;
      ctx.beginPath();
      ctx.roundRect(x - w / 2 - 3, y - h / 2 - 3, w + 6, h + 6, BOX_R + 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawChar(ctx, n, view, hoverNode) {
    const r = nodeR(n);
    const isHover = hoverNode === n && focused !== n;
    ctx.globalAlpha = n.drawDim;
    ctx.drawImage(n.avatar, n.pos.x - r, n.pos.y - r, r * 2, r * 2);
    if (isHover) {
      ctx.strokeStyle = "rgba(122,162,247,0.8)";
      ctx.lineWidth = 2 / view.s;
      ctx.beginPath();
      ctx.arc(n.pos.x, n.pos.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 名字标签: 放大/聚焦/悬停时显示, 字号屏幕恒定 (Obsidian 风格)
    const showLabel = focused === n || hoverNode === n || view.s > 0.65;
    if (showLabel) {
      ctx.font = `500 ${11 / view.s}px ${FONT_FAMILY}`;
      ctx.fillStyle = focused === n ? "#a9b1d6" : "#565f89";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(n.label, n.pos.x, n.pos.y + r + 5 / view.s);
    }
    ctx.globalAlpha = 1;
  }

  function drawHighlight(ctx, t) {
    if (!focused || focused.drawDim <= 0.02) return;
    const pulse = 0.55 + 0.45 * Math.sin(t * 4.2);
    const x = focused.pos.x, y = focused.pos.y;

    if (focusedKind === "char") {
      const r = nodeR(focused);
      // 光晕 (外扩更远)
      const g = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.9);
      g.addColorStop(0, "rgba(122,162,247,0.62)");
      g.addColorStop(0.4, "rgba(122,162,247,0.3)");
      g.addColorStop(1, "rgba(122,162,247,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.9, 0, Math.PI * 2);
      ctx.fill();
      // 光环
      ctx.strokeStyle = `rgba(122,162,247,${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, y, r + 5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const sf = (focused.sizeFactor || 1) * focused.scaleCur;
      const w = focused.w0 * sf, h = focused.h0 * sf;
      const g = ctx.createRadialGradient(x, y, 4, x, y, Math.max(w, h) * 1.35);
      g.addColorStop(0, "rgba(192,202,245,0.5)");
      g.addColorStop(0.5, "rgba(192,202,245,0.22)");
      g.addColorStop(1, "rgba(192,202,245,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(w, h) * 1.35, 0, Math.PI * 2);
      ctx.fill();
      // 呼吸边框
      ctx.strokeStyle = focused.seriesColor;
      ctx.lineWidth = 2.6 + pulse * 1.6;
      ctx.beginPath();
      ctx.roundRect(x - w / 2 - 3 - pulse * 2, y - h / 2 - 3 - pulse * 2,
        w + 6 + pulse * 4, h + 6 + pulse * 4, BOX_R + 3);
      ctx.stroke();
    }
  }

  return {
    nodes,
    byId,

    setSeriesPairs(pairs) { seriesPairs = pairs; },
    setCharPairs(pairs) { charPairs = pairs; },

    highlight(node, kind) { focused = node; focusedKind = kind; },
    clearHighlight() { focused = null; focusedKind = null; },
    isFocused(node) { return focused === node; },

    /** 聚焦模式下节点向目标缓动 */
    ease(dt) {
      const k = 1 - Math.exp(-5.5 * dt);
      for (const n of nodes) {
        if (n.opacityTarget === 0 || n.pinned) continue;
        n.pos.x += (n.target.x - n.pos.x) * k;
        n.pos.y += (n.target.y - n.pos.y) * k;
      }
    },

    /** 淡入淡出 + 悬停暗化 + 尺寸缓动; hoverSet = 悬停节点及其邻接集合 */
    fades(dt, hoverSet) {
      const k = 1 - Math.exp(-6 * dt);
      const kd = 1 - Math.exp(-9 * dt);
      const ks = 1 - Math.exp(-5 * dt);
      for (const n of nodes) {
        if (n.opacityTarget !== n.opacity) {
          n.opacity += (n.opacityTarget - n.opacity) * k;
          if (n.opacityTarget === 0 && n.opacity < 0.012) n.opacity = 0;
        }
        // 悬停: 与悬停节点无关的节点暗沉 (Obsidian 式聚焦)
        const dimT = hoverSet ? (hoverSet.has(n.id) ? 1 : 0.15) : 1;
        n.hoverDim += (dimT - n.hoverDim) * kd;
        n.drawDim = n.opacity * n.hoverDim;
        // 尺寸缓动: 入场弹出 (scaleCur 0.01 -> 1) + 聚焦放大 (scaleMul)
        n.scaleCur += (n.scaleMul - n.scaleCur) * ks;
      }
      if (seriesAlpha < 1) seriesAlpha = Math.min(1, seriesAlpha + dt * 2.2);
      if (charAlpha < 1) charAlpha = Math.min(1, charAlpha + dt * 2.2);
    },

    /** 连线切换后重置淡入 */
    fadeInEdges() { seriesAlpha = 0; charAlpha = 0; },

    /** 节点世界包围盒尺寸 (适配视图用) */
    extent(n, out) {
      if (n.role === "char") {
        const r = nodeR(n);
        out.w = r * 2; out.h = r * 2 + 16; // 含标签
      } else {
        const sf = (n.sizeFactor || 1) * n.scaleCur;
        out.w = n.w0 * sf; out.h = n.h0 * sf;
      }
      return out;
    },

    /** 世界坐标命中测试 */
    pick(wx, wy) {
      let best = null;
      for (const n of nodes) {
        if (n.opacity <= 0.02) continue;
        if (n.role === "char") {
          const r = nodeR(n) + 4;
          const dx = n.pos.x - wx, dy = n.pos.y - wy;
          if (dx * dx + dy * dy < r * r) { best = n; }
        } else {
          const sf = (n.sizeFactor || 1) * n.scaleCur;
          const w = n.w0 * sf / 2 + 4, h = n.h0 * sf / 2 + 4;
          if (Math.abs(n.pos.x - wx) < w && Math.abs(n.pos.y - wy) < h) { best = n; }
        }
      }
      return best;
    },

    /** 渲染一帧 (调用前 ctx 已按 view 变换) */
    draw(ctx, view, t, hoverNode) {
      drawEdgesPer(ctx, charPairs, 1.0, charAlpha, view);
      drawEdgesPer(ctx, seriesPairs, 1.4, seriesAlpha, view);
      for (const n of nodes) {
        if (n.opacity <= 0.02) continue;
        if (n.role === "char") drawChar(ctx, n, view, hoverNode);
      }
      for (const n of nodes) {
        if (n.opacity <= 0.02) continue;
        if (n.role === "movie") drawMovie(ctx, n, t, view, hoverNode);
      }
      drawHighlight(ctx, t);
    },
  };
}
