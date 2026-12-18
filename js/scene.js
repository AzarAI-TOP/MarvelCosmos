// ============================================================
// 3D 场景初始化: 渲染器 / 相机 / 灯光 / 星空背景
// ============================================================
import * as THREE from '../libs/three.module.js';

export function initScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  // 极限优化: 像素比封顶 2, 高分屏不浪费填充率
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090f);
  scene.fog = new THREE.FogExp2(0x07090f, 0.011);

  const camera = new THREE.PerspectiveCamera(
    55, window.innerWidth / window.innerHeight, 0.1, 600
  );
  camera.position.set(18, 12, 30);

  // 灯光: 半球光铺底 + 方向光塑形 + 补光
  const hemi = new THREE.HemisphereLight(0x9db4d8, 0x0a0d14, 1.6);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffffff, 2.0);
  dir.position.set(8, 14, 8);
  scene.add(dir);
  const rim = new THREE.DirectionalLight(0x4f6fa8, 0.8);
  rim.position.set(-12, -4, -10);
  scene.add(rim);

  // 星空粒子: 单个 Points, 加色混合, 缓慢旋转
  const starGeo = new THREE.BufferGeometry();
  const starCount = 1400;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 55 + Math.random() * 90;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
    starPos[i * 3 + 2] = r * Math.cos(ph);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0x93a7c9, size: 1.6, sizeAttenuation: false,
    transparent: true, opacity: 0.7, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
  scene.add(stars);

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  return { renderer, scene, camera, stars, onResize };
}
