// ============================================================
// 图谱构建: 节点网格 (角色球体带照片 / 电影八面体) + 标签精灵
// + 两类连线 (系列时间线 / 角色出演) + 高亮环与光晕
// 优化: 共享几何体, 连线单次绘制, 透明淡出后置 visible=false 跳过渲染
// ============================================================
import * as THREE from '../libs/three.module.js';

const SPHERE_GEO = new THREE.SphereGeometry(1, 28, 20);
const DIAMOND_GEO = new THREE.OctahedronGeometry(1, 0);
const RING_GEO = new THREE.TorusGeometry(1.5, 0.03, 8, 72);
const FALLBACK_COLORS = ["#c9503f", "#4f8fd8", "#58a84a", "#b8863f", "#6d5bd0", "#d86ba0", "#67c3f2", "#e07b39"];

const CHAR_ACCENT = 0xff6b6b;

// ---------- 纹理工具 ----------
function makeFallbackTexture(name, colorHex) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 140);
  g.addColorStop(0, colorHex);
  g.addColorStop(1, "#0b0e16");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(128, 128, 122, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.94)";
  ctx.font = 'bold 108px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(name[0], 128, 140);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  const loader = new THREE.TextureLoader();
  const maxAniso = 4;
  const nodes = [];
  const byId = new Map();

  // ---- 角色: 球体 + 照片 ----
  CHARACTERS.forEach((c, i) => {
    const fallback = makeFallbackTexture(c.cn, FALLBACK_COLORS[i % FALLBACK_COLORS.length]);
    const mat = new THREE.MeshPhongMaterial({
      map: fallback, transparent: true, opacity: 1,
      specular: new THREE.Color(0x23232e), shininess: 14,
    });
    const mesh = new THREE.Mesh(SPHERE_GEO, mat);
    mesh.scale.setScalar(1.12);
    scene.add(mesh);

    if (c.img) {
      loader.load(
        c.img,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          mat.map = tex;
          mat.needsUpdate = true;
        },
        undefined,
        () => { /* 加载失败 -> 保持兜底纹理 */ }
      );
    }

    const { tex, aspect } = makeLabelTexture(c.cn);
    const lmat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 1, depthWrite: false });
    const label = new THREE.Sprite(lmat);
    label.scale.set(1.3 * aspect, 1.3, 1);
    scene.add(label);

    const pos = new THREE.Vector3();
    nodes.push({
      id: c.id, role: "char", data: c, mesh, mat, label, labelMat: lmat,
      pos, vel: new THREE.Vector3(), target: pos.clone(),
      opacity: 1, opacityTarget: 1, labelY: -1.95, bobPhase: i * 1.7,
      scaleMul: 1, scaleCur: 1, baseScale: 1.12,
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
    mesh.scale.setScalar(0.95);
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
      scaleMul: 1, scaleCur: 1, baseScale: 0.95,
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
        // 缩放 (聚焦放大平滑过渡)
        n.scaleCur += (n.scaleMul - n.scaleCur) * (1 - Math.exp(-5 * dt));
        n.mesh.scale.setScalar(n.baseScale * n.scaleCur);
        // 电影节点轻微浮动
        if (n.role === "movie") {
          n.mesh.position.y += Math.sin(t * 0.8 + n.bobPhase) * 0.08;
        }
        n.label.position.copy(n.mesh.position);
        n.label.position.y += n.labelY;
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
        // 角色聚焦放大后光环同步放大
        const ringBase = focused.role === "char" ? focused.scaleCur * 1.34 : 1;
        ring.scale.setScalar(pulse * ringBase);
        wire.scale.setScalar(1.5 * pulse);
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
        if (raycaster.ray.distanceToPoint(n.pos) < 1.6) {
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
