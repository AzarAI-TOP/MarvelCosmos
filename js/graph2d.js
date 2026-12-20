// ============================================================
// 2D 图谱绘制: 角色圆形头像盘 / 电影圆角矩形(内嵌片名)
// + 系列时间线与出演连线 + 聚焦高亮 (Obsidian Graph 风格)
// 优化: 头像盘一次性预渲染为离屏 canvas, 每帧仅 drawImage
// ============================================================

const CHAR_R = 15;          // 角色头像盘基准半径 (px, scale=1)
const BOX_H = 30;           // 电影盒基准高度
const BOX_R = 8;            // 圆角
const BOX_PAD_X = 14;       // 盒内文字左右留白
const LABEL_PX = 11;        // 角色名标签字号 (屏幕像素恒定)
const LABEL_GAP = 5;        // 头像盘下缘到标签顶部的间距 (屏幕像素)
const LABEL_LINE = 14;      // 标签占位高度 (屏幕像素)
const LABEL_COLORS = ["#c0caf5", "#a9b1d6", "#7c85b3"]; // 聚焦/悬停 · 悬停邻居 · 避让后的其余
const FONT_FAMILY = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';
const FALLBACK_RING = "#8a93b8"; // 无出演记录时的中性环色

let cardCap = Infinity;     // 电影卡片尺寸系数上限 (聚焦模式压低, 卡片不喧宾夺主)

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

/** 角色首次登场系列的配色 (缺失时为中性色) */
function debutRingColor(cid, MOVIES, seriesById) {
  let first = null;
  for (const m of MOVIES) {
    if (!m.chars.includes(cid)) continue;
    if (!first || m.year < first.year) first = m;
  }
  return first ? seriesById[first.series].color : FALLBACK_RING;
}

// ============================================================
export function buildGraph2d(data) {
  const { MOVIES, CHARACTERS, seriesById } = data;
  const nodes = [];
  const byId = new Map();

  const mctx = document.createElement("canvas").getContext("2d");

  // ---- 角色 (环色 = 首次登场系列配色, 与电影描边同一套语义) ----
  CHARACTERS.forEach((c) => {
    const ringCol = debutRingColor(c.id, MOVIES, seriesById);
    mctx.font = `500 ${LABEL_PX}px ${FONT_FAMILY}`;
    nodes.push({
      id: c.id, role: "char", data: c,
      avatar: makeAvatar(c.cn, c.img, ringCol),
      ringColor: ringCol,
      baseR: CHAR_R,
      label: c.cn,
      labelW: Math.ceil(mctx.measureText(c.cn).width),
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
    mctx.font = `500 13px ${FONT_FAMILY}`;
    const w0 = Math.max(58, Math.ceil(mctx.measureText(m.cn).width) + BOX_PAD_X * 2);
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
  let labelCount = 0;

  // ---- 尺寸: 卡片受上限约束 (聚焦模式), final 取目标倍数 (取景用) ----
  function cardSf(n, final) {
    const mul = final ? (n.scaleMul || 1) : n.scaleCur;
    return Math.min((n.sizeFactor || 1) * mul, cardCap);
  }
  function charR(n, final) {
    const mul = final ? (n.scaleMul || 1) : n.scaleCur;
    return n.baseR * (n.sizeFactor || 1) * mul;
  }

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
    const sf = cardSf(n);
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
    const r = charR(n);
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
    ctx.globalAlpha = 1;
  }

  /** 聚焦光晕/呼吸边框: 画在节点之下, 只在外圈可见 (不洗头像、不盖标签) */
  function drawHighlight(ctx, t) {
    if (!focused || focused.drawDim <= 0.02) return;
    const pulse = 0.55 + 0.45 * Math.sin(t * 4.2);
    const x = focused.pos.x, y = focused.pos.y;

    if (focusedKind === "char") {
      const r = charR(focused);
      const g = ctx.createRadialGradient(x, y, r * 0.85, x, y, r * 2.9);
      g.addColorStop(0, "rgba(122,162,247,0.55)");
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
      ctx.arc(x, y, r + 6 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const sf = cardSf(focused);
      const w = focused.w0 * sf, h = focused.h0 * sf;
      const hr = Math.max(w, h) * 0.6 + h * 0.9;
      const g = ctx.createRadialGradient(x, y, 4, x, y, hr);
      g.addColorStop(0, "rgba(192,202,245,0.42)");
      g.addColorStop(0.5, "rgba(192,202,245,0.2)");
      g.addColorStop(1, "rgba(192,202,245,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, hr, 0, Math.PI * 2);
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

  /**
   * 标签分级 + 避让 (屏幕像素空间):
   *   0 级 聚焦/悬停节点   1 级 悬停邻居   2 级 其余 (按连接度贪心放置, 碰撞即弃)
   * 2 级标签不得压在电影卡片 / 已放标签 / 其他角色圆盘上; 宁缺毋滥。
   */
  function planLabels(view, hoverNode, hoverSet) {
    const out = [];
    const W = view.w, H = view.h;
    const sx = (wx) => (wx - view.x) * view.s + W / 2;
    const sy = (wy) => (wy - view.y) * view.s + H / 2;
    const inter = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

    const cards = [];
    const discs = new Map();
    for (const n of nodes) {
      if (n.opacity <= 0.02) continue;
      if (n.role === "movie") {
        const sf = cardSf(n);
        const px = sx(n.pos.x), py = sy(n.pos.y);
        const hw = n.w0 * sf * view.s / 2, hh = n.h0 * sf * view.s / 2;
        cards.push({ x0: px - hw, y0: py - hh, x1: px + hw, y1: py + hh });
      } else {
        const r = charR(n) * view.s;
        const px = sx(n.pos.x), py = sy(n.pos.y);
        discs.set(n.id, { x0: px - r, y0: py - r, x1: px + r, y1: py + r });
      }
    }

    const tierOf = (n) => (n === focused || n === hoverNode) ? 0
      : (hoverSet && hoverSet.has(n.id)) ? 1 : 2;
    const chars = nodes.filter(n => n.role === "char" && n.opacity > 0.02);
    chars.sort((a, b) => tierOf(a) - tierOf(b) || (b.sizeFactor || 1) - (a.sizeFactor || 1));

    const placed = [];
    for (const n of chars) {
      const t = tierOf(n);
      const r = charR(n) * view.s;
      // 0 级标签再让开外圈光环 (r + 6~10px), 避免被光环/悬停环穿过
      const gap = t === 0 ? LABEL_GAP + 7 : LABEL_GAP;
      const px = sx(n.pos.x), py = sy(n.pos.y) + r + gap;
      const w = n.labelW || 40;
      const box = { x0: px - w / 2 - 3, x1: px + w / 2 + 3, y0: py - 2, y1: py + LABEL_LINE };
      if (t > 0) {
        if (box.x1 < 0 || box.x0 > W || box.y1 < 0 || box.y0 > H) continue;
        let clash = cards.some(c => inter(c, box)) || placed.some(p => inter(p, box));
        if (!clash) {
          for (const [id, d] of discs) {
            if (id !== n.id && inter(d, box)) { clash = true; break; }
          }
        }
        if (clash) continue;
      }
      placed.push(box);
      out.push({ n, x: n.pos.x, y: n.pos.y + charR(n) + gap / view.s, alpha: n.drawDim, tier: t });
    }
    return out;
  }

  function drawLabels(ctx, view, list) {
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const it of list) {
      if (it.alpha <= 0.02) continue;
      ctx.globalAlpha = it.alpha;
      ctx.fillStyle = LABEL_COLORS[it.tier];
      ctx.font = `${it.tier === 0 ? 600 : 500} ${LABEL_PX / view.s}px ${FONT_FAMILY}`;
      ctx.fillText(it.n.label, it.x, it.y);
    }
    ctx.globalAlpha = 1;
  }

  return {
    nodes,
    byId,

    setSeriesPairs(pairs) { seriesPairs = pairs; },
    setCharPairs(pairs) { charPairs = pairs; },
    /** 聚焦模式压低卡片尺寸 (cap = Infinity 恢复) */
    setCardCap(cap) { cardCap = cap; },

    highlight(node, kind) { focused = node; focusedKind = kind; },
    clearHighlight() { focused = null; focusedKind = null; },
    isFocused(node) { return focused === node; },
    labelCount: () => labelCount,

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

    /** 节点世界包围盒尺寸; final=true 取目标倍数 (聚焦取景用) */
    extent(n, out, final = false) {
      if (n.role === "char") {
        const r = charR(n, final);
        out.w = Math.max(r * 2, n.labelW || 0);
        out.h = r * 2 + 16; // 含标签
      } else {
        const sf = cardSf(n, final);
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
          const r = charR(n) + 4;
          const dx = n.pos.x - wx, dy = n.pos.y - wy;
          if (dx * dx + dy * dy < r * r) { best = n; }
        } else {
          const sf = cardSf(n);
          const w = n.w0 * sf / 2 + 4, h = n.h0 * sf / 2 + 4;
          if (Math.abs(n.pos.x - wx) < w && Math.abs(n.pos.y - wy) < h) { best = n; }
        }
      }
      return best;
    },

    /** 渲染一帧 (调用前 ctx 已按 view 变换) */
    draw(ctx, view, t, hoverNode, hoverSet) {
      drawEdgesPer(ctx, charPairs, 1.0, charAlpha, view);
      drawEdgesPer(ctx, seriesPairs, 1.4, seriesAlpha, view);
      drawHighlight(ctx, t);   // 光晕在节点之下
      for (const n of nodes) {
        if (n.opacity <= 0.02) continue;
        if (n.role === "char") drawChar(ctx, n, view, hoverNode);
      }
      for (const n of nodes) {
        if (n.opacity <= 0.02) continue;
        if (n.role === "movie") drawMovie(ctx, n, t, view, hoverNode);
      }
      const labels = planLabels(view, hoverNode, hoverSet);
      labelCount = labels.length;
      drawLabels(ctx, view, labels);
    },
  };
}
