// ============================================================
// 图谱构建: 节点网格 (角色球体带照片 / 电影八面体) + 标签精灵
// + 两类连线 (系列时间线 / 角色出演) + 高亮环与光晕
// 优化: 共享几何体, 连线单次绘制, 透明淡出后置 visible=false 跳过渲染
// ============================================================
import * as THREE from '../libs/three.module.js';

const DISC_GEO = new THREE.PlaneGeometry(2, 2);
const DIAMOND_GEO = new THREE.OctahedronGeometry(1, 0);
const RING_GEO = new THREE.TorusGeometry(1.5, 0.03, 8, 72);
const FALLBACK_COLORS = ["#c9503f", "#4f8fd8", "#58a84a", "#b8863f", "#6d5bd0", "#d86ba0", "#67c3f2", "#e07b39"];

const CHAR_ACCENT = 0xff6b6b;

// ---------- 纹理工具 ----------
/**
 * 圆形头像盘纹理: 方形照片 cover 裁剪进圆形 + 彩色描边
 * 纵向取景偏向顶部 (人物头部通常在上方, 避免切头)
 * 照片加载失败/缺失时显示 渐变底色 + 首字
 */
function makeAvatarTexture(imgSrc, name, ringColor) {
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d");

  const strokeRing = () => {
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
    ctx.stroke();
  };

  const drawFallback = () => {
    const g = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
    g.addColorStop(0, ringColor);
    g.addColorStop(1, "#0b0e16");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.font = 'bold 108px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(name[0], S / 2, S / 2 + 10);
    strokeRing();
  };

  const drawPhoto = (img) => {
    ctx.clearRect(0, 0, S, S);
    const s = Math.max(S / img.width, S / img.height);
    const w = img.width * s, h = img.height * s;
    const dx = (S - w) / 2;
    // 取景偏上: 竖图裁上部 30%, 横图略偏上 42% (头部优先)
    const dy = h > S ? (S - h) * 0.30 : (S - h) * 0.42;
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, dx, dy, w, h);
    ctx.restore();
    strokeRing();
  };

  drawFallback();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (imgSrc) {
    const img = new Image();
    img.onload = () => { drawPhoto(img); tex.needsUpdate = true; };
    img.src = imgSrc;
  }
  return tex;
}

function makeGlowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.35, "rgba(255,255,255,0.32)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeLabelTexture(text) {
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = '500 34px "Microsoft YaHei", "PingFang SC", sans-serif';
  const w = Math.ceil(probe.measureText(text).width) + 48;
  // 2 的幂宽度, 保证 mipmap 兼容
  const pw = w <= 256 ? 256 : w <= 512 ? 512 : 1024;
  const c = document.createElement("canvas");
  c.width = pw; c.height = 96;
  const ctx = c.getContext("2d");
  ctx.font = probe.font;
  ctx.fillStyle = "#d7dded";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.85)";
  ctx.shadowBlur = 8;
  ctx.fillText(text, pw / 2, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: pw / 96 };
}

// ---------- 连线对象 ----------
function makeLines() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(6), 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 1,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const obj = new THREE.LineSegments(geo, mat);
  obj.frustumCulled = false;
  obj._pairs = [];
  return obj;
}

function setLines(obj, pairs) {
  obj._pairs = pairs;
  const n = pairs.length;
  const pos = new Float32Array(n * 6);
  const col = new Float32Array(n * 6);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    c.set(pairs[i][2]);
    col[i * 6] = c.r; col[i * 6 + 1] = c.g; col[i * 6 + 2] = c.b;
    col[i * 6 + 3] = c.r; col[i * 6 + 4] = c.g; col[i * 6 + 5] = c.b;
  }
  const g = obj.geometry;
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  obj.visible = n > 0;
  obj.material.opacity = 0; // 淡入
}

// ============================================================
export function buildGraph(scene, camera, data) {
  const { SERIES, MOVIES, CHARACTERS, seriesById } = data;
  const nodes = [];
  const byId = new Map();

  // ---- 角色: 圆形头像盘 (始终面向相机) ----
  CHARACTERS.forEach((c, i) => {
    const ringCol = FALLBACK_COLORS[i % FALLBACK_COLORS.length];
    const tex = makeAvatarTexture(c.img, c.cn, ringCol);
    const mat = new THREE.MeshLambertMaterial({
      map: tex, transparent: true, opacity: 1, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(DISC_GEO, mat);
    mesh.scale.setScalar(1.25);
    scene.add(mesh);

    const { tex: labelTex, aspect } = makeLabelTexture(c.cn);
    const lmat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, opacity: 1, depthWrite: false });
    const label = new THREE.Sprite(lmat);
    label.scale.set(1.3 * aspect, 1.3, 1);
    scene.add(label);

    const pos = new THREE.Vector3();
    nodes.push({
      id: c.id, role: "char", data: c, mesh, mat, label, labelMat: lmat,
      pos, vel: new THREE.Vector3(), target: pos.clone(),
      opacity: 1, opacityTarget: 1, labelY: -1.95, bobPhase: i * 1.7,
      scaleMul: 1, scaleCur: 1, baseScale: 1.25,
    });
    byId.set(c.id, nodes[nodes.length - 1]);
  });

  // ---- 电影: 八面体 ----
  MOVIES.forEach((m, i) => {
    const sc = seriesById[m.series];
    const col = new THREE.Color(sc.color);
    const mat = new THREE.MeshPhongMaterial({
      color: col, emissive: col.clone().multiplyScalar(0.34),
      flatShading: true, transparent: true, opacity: 1,
      specular: new THREE.Color(0x666677), shininess: 42,
    });
    const mesh = new THREE.Mesh(DIAMOND_GEO, mat);
    mesh.scale.setScalar(1.5);
    scene.add(mesh);

    const { tex, aspect } = makeLabelTexture(`${m.cn} ${m.year}`);
    const lmat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 1, depthWrite: false });
    const label = new THREE.Sprite(lmat);
    label.scale.set(1.3 * aspect, 1.3, 1);
    scene.add(label);

    const pos = new THREE.Vector3();
    nodes.push({
      id: m.id, role: "movie", data: m, mesh, mat, label, labelMat: lmat,
      pos, vel: new THREE.Vector3(), target: pos.clone(),
      opacity: 1, opacityTarget: 1, labelY: -1.9, bobPhase: i * 1.3,
      scaleMul: 1, scaleCur: 1, baseScale: 1.5,
    });
    byId.set(m.id, nodes[nodes.length - 1]);
  });

  // ---- 连线 ----
  const linesSeries = makeLines();
  const linesChars = makeLines();
  scene.add(linesSeries);
  scene.add(linesChars);

  // ---- 高亮: 环 (角色) / 线框 (电影) + 光晕 ----
  const ring = new THREE.Mesh(
    RING_GEO,
    new THREE.MeshBasicMaterial({
      color: CHAR_ACCENT, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    })
  );
  ring.visible = false;
  scene.add(ring);

  const wire = new THREE.LineSegments(
    new THREE.EdgesGeometry(DIAMOND_GEO),
    new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    })
  );
  wire.visible = false;
  scene.add(wire);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: CHAR_ACCENT, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  glow.scale.set(8, 8, 1);
  glow.visible = false;
  scene.add(glow);

  let focused = null; // 当前高亮节点

  const raycaster = new THREE.Raycaster();

  return {
    nodes,
    byId,

    // 设置各类连线 (pairs: [idA, idB, colorHex])
    setSeriesPairs(pairs) { setLines(linesSeries, pairs); },
    setCharPairs(pairs) { setLines(linesChars, pairs); },

    highlight(node, kind) {
      focused = node;
      if (kind === "char") {
        ring.visible = true; wire.visible = false;
        ring.material.color.set(CHAR_ACCENT);
        glow.material.color.set(CHAR_ACCENT);
        glow.scale.set(8, 8, 1);
      } else {
        ring.visible = false; wire.visible = true;
        const col = new THREE.Color(seriesById[node.data.series].color);
        wire.material.color.copy(col);
        glow.material.color.copy(col);
        glow.scale.set(7, 7, 1);
      }
      glow.visible = true;
    },

    clearHighlight() {
      focused = null;
      ring.visible = false;
      wire.visible = false;
      glow.visible = false;
    },

    /** 聚焦模式下: 节点位置向目标缓动 */
    ease(dt) {
      const k = 1 - Math.exp(-5.5 * dt);
      for (const n of nodes) {
        if (n.opacityTarget === 0) continue;
        n.pos.lerp(n.target, k);
      }
    },

    /** 同步网格位置 + 标签 + 淡入淡出 + 高亮跟随 */
    update(dt, t) {
      for (const n of nodes) {
        const v = n.mesh.visible;
        // 淡入淡出
        if (n.opacityTarget !== n.opacity || v !== (n.opacityTarget > 0)) {
          n.opacity += (n.opacityTarget - n.opacity) * (1 - Math.exp(-6 * dt));
          if (n.opacityTarget === 0 && n.opacity <= 0.012) {
            n.opacity = 0;
            n.mesh.visible = false;
            n.label.visible = false;
          } else {
            if (!v) { n.mesh.visible = true; n.label.visible = true; }
            n.mat.opacity = n.opacity;
            n.labelMat.opacity = n.opacity;
          }
        }
        if (!n.mesh.visible) continue;

        // 位置
        n.mesh.position.copy(n.pos);
        // 角色头像盘始终面向相机 (billboard)
        if (n.role === "char") n.mesh.quaternion.copy(camera.quaternion);
        // 缩放 (出入度定标 × 聚焦放大, 平滑过渡)
        n.scaleCur += (n.scaleMul - n.scaleCur) * (1 - Math.exp(-5 * dt));
        n.mesh.scale.setScalar(n.baseScale * (n.sizeFactor || 1) * n.scaleCur);
        // 电影节点轻微浮动
        if (n.role === "movie") {
          n.mesh.position.y += Math.sin(t * 0.8 + n.bobPhase) * 0.08;
        }
        // 标签跟随, 偏移随当前尺寸动态变化 (角色盘: 避开光环; 电影: 避开线框)
        n.label.position.copy(n.mesh.position);
        const wr = n.baseScale * (n.sizeFactor || 1) * n.scaleCur;
        n.label.position.y -= n.role === "char" ? wr * 1.18 + 0.85 : wr * 1.35 + 0.75;
      }

      // 连线位置 (单次绘制全部边)
      updateLineObj(linesSeries, byId);
      updateLineObj(linesChars, byId);

      // 连线淡入
      for (const o of [linesSeries, linesChars]) {
        if (o.visible && o.material.opacity < 1) {
          o.material.opacity = Math.min(1, o.material.opacity + dt * 2.2);
        }
      }

      // 高亮跟随 + 脉冲
      if (focused && focused.mesh.visible) {
        const p = focused.mesh.position;
        ring.position.copy(p);
        wire.position.copy(p);
        glow.position.copy(p);
        ring.lookAt(camera.position);
        const pulse = 1 + Math.sin(t * 4.2) * 0.06;
        // 光环/线框跟随节点尺寸
        const ringBase = focused.role === "char"
          ? (focused.scaleCur * (focused.sizeFactor || 1) * focused.baseScale) * 1.18 / 1.5
          : 1;
        ring.scale.setScalar(pulse * ringBase);
        wire.scale.setScalar(pulse * (focused.scaleCur * (focused.sizeFactor || 1) * focused.baseScale) * 1.3);
      } else if (focused && !focused.mesh.visible) {
        ring.visible = false; wire.visible = false; glow.visible = false;
      }
    },

    /** 拾取: 射线距节点球心的距离判定, 无需射线求交网格 */
    pick(camera, ndc) {
      raycaster.setFromCamera(ndc, camera);
      let best = null, bestD = Infinity;
      for (const n of nodes) {
        if (!n.mesh.visible) continue;
        if (raycaster.ray.distanceToPoint(n.pos) < 2.0) {
          const dc = n.pos.distanceToSquared(camera.position);
          if (dc < bestD) { bestD = dc; best = n; }
        }
      }
      return best;
    },
  };
}

function updateLineObj(obj, byId) {
  const pairs = obj._pairs;
  if (!obj.visible || !pairs.length) return;
  const pos = obj.geometry.attributes.position.array;
  for (let i = 0; i < pairs.length; i++) {
    const a = byId.get(pairs[i][0]);
    const b = byId.get(pairs[i][1]);
    if (!a || !b) continue;
    pos[i * 6] = a.pos.x; pos[i * 6 + 1] = a.pos.y; pos[i * 6 + 2] = a.pos.z;
    pos[i * 6 + 3] = b.pos.x; pos[i * 6 + 4] = b.pos.y; pos[i * 6 + 5] = b.pos.z;
  }
  obj.geometry.attributes.position.needsUpdate = true;
}
