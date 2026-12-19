# MarvelCosmos 项目交接文档（Agent-Coder）

> 本文件由 default profile 编写，2026-12-19 交接。接手后请先读本文件与技能
> `threejs-electron-apps`（已同步到本 profile 的 skills），再动代码。

## 一、项目是什么

漫威电影宇宙关系图桌面应用（Electron + 纯 Canvas2D，零运行时依赖）。
数据：33 部电影 · 14 个系列 · 43 位角色，共 76 节点。
用户（AzarAI）的核心需求已经历多轮迭代打磨，**以下交互行为是验收标准，改动前必须保持**：

1. 启动：中心绽放入场动画，节点按电影年份顺序浮现（约 8s 走完）
2. 滑条：响应时间左右对称（不是位置可逆），变化丝滑、无卡顿、全程无节点覆盖
3. 拖拽：被拖节点帧同步平滑跟随，邻居实时让位（活物理），松手平滑回弹，无闪现
4. hover：无关节点/连线暗沉（Obsidian 式聚焦）
5. 点击节点进入聚焦模式，再点同一节点平滑 undo 返回
6. 电影节点 > 角色节点，大小与连线数正相关；电影卡片内嵌中文片名
7. 电影详情页用 B 站封面（本地打包 `assets/covers/`，运行时零网络请求）
8. 暗色 Tokyo Night 配色（bg `#1a1b26` / fg `#c0caf5`），中文 UI

## 二、运行

```bash
cd C:/Users/ASUS/AzarAI-TOP/marvel-cosmos
npx electron .          # 桌面运行
python -m http.server 8787   # 浏览器调试 (http://localhost:8787/index.html)
```

- 重启约定：**先 `taskkill //F //IM electron.exe`（git-bash 双斜杠）再启动**，
  用户明确要求"关旧的、开新的"由 Agent 自己完成。
- Electron 在本机安装如失败：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。
- 启动日志里的 starship.exe PermissionDenied 警告与本项目无关，忽略。

## 三、文件地图

| 文件 | 职责 |
|---|---|
| `main.js` | Electron 主进程（含单实例锁） |
| `index.html` | CSP（`default-src 'self'`）、HUD、左下角滑条卡片、hint |
| `js/data.js` | 33 电影 / 14 系列 / 43 角色静态数据 |
| `js/graph2d.js` | 2D 节点构建/渲染：角色=圆形头像盘、电影=圆角矩形卡片内嵌片名 |
| `js/layout.js` | 力导向 `Sim`：mulberry32 种子随机、`reseed/seed`、`reset(spread)`、`warm(steps,h)`、可重入 `collide()`（含 `COLLIDE_PUSH_CAP`） |
| `js/view.js` | 2D 视图变换（用 `window.innerWidth/innerHeight`，显式设 canvas 尺寸） |
| `js/panel.js` | 右侧详情面板（电影用 B 站封面 + 系列色渐变兜底） |
| `js/app.js` | 编排核心：模式状态机、确定性求解管道、滑条、拖拽、入场动画、hover 暗化 |
| `css/style.css` | Tokyo Night 暗色样式 |
| `tools/fetch_covers.py` | B 站封面离线抓取（WBI 签名，33/33 已抓完，一般不用再跑） |
| `tools/tune_layout.js` | 2D 布局离线调参 |
| `assets/chars/` `assets/covers/` | 本地图片（+manifest.json），零网络 |

## 四、核心系统（都是踩坑踩出来的，勿乱动）

### 1. 确定性求解管道（滑条）
- **布局 = f(参数)**：`solveLayout` 用独立 `layoutSim`，每次 `reseed(42)` +
  `reset(6)` + 分块 warm（4×175 @0.12 + 1×200 @0.08）+ 碰撞清扫循环
  （直至最差违规 <0.1px，上限 40 遍）。同参数必得相同布局。
- **分块跨帧执行**：求解状态机 `solveJob`（warm→relax→sweep），每帧只跑
  ~3-4ms。曾经同步 25ms 跑在 rAF 里 → 用户报"卡卡的"。
- **临界阻尼弹簧追踪目标**（K=20, τ≈0.22s, 速度上限 350px/s）：
  `v += (target−pos)·K·dt; v *= e^(−2√K·dt); pos += v·dt`。
  不用 easeOutCubic 补间重启（顿挫），不用指数平滑（太快，用户嫌不丝滑）。
- **滑行防覆盖**：积分按 ≤16ms 子步长切分，每子步顺序：
  弹簧加速 → `contactDamp()`（接触阻尼在**位置积分之前**清零接近速度，
  6px 提前带）→ 位置积分 → `collide()` 兜底；帧末再加收敛清扫循环
  （collide + 违规检查直至 <1px，上限 8 遍）。
- 节流 120ms；`finishSolve` 在拖拽进行中不发布目标。

### 2. 拖拽（活物理）
- pointerdown：pin 节点、**初始化 dragTarget = 节点当前位置**（默认 (0,0)
  会把节点拽向世界原点）、取消 layoutTarget 并清零速度。
- pointermove：**只更新 dragTarget**（直接设位置=按事件频率跳动→闪现），
  **必须 return**（落入平移分支→视图与节点同动→节点飞走，实测 961px 世界跳变）。
- 主循环：跟随弹簧（τ≈25ms 帧同步）→ 5×`sim.step(0.08)`（活物理期间
  `COLLIDE_PUSH_CAP=3`，邻居分几帧让位）→ 释放后 `dragRelax=140` 松弛预算。
- 甩动 ×0.18、限速 500px/s。

### 3. 模式与交互
- 三模式：overview（力导向）/ character（星状聚焦）/ chain（系列时间线链）。
- `undoStack`/`undoFocus`：点同一节点弹栈平滑返回；pointerup 中
  `downMoved > 5` 才算拖拽，否则落聚焦逻辑（早 return 会吞掉点击）。

### 4. 关键常数
- seed=42；滑条默认：节点间距 16（COLLIDE_PAD）、斥力 1.0（REPULSION 60, 1/r 衰减）、
  连线长度 1.0（REST_MUL）、向心力 0.006（CENTER_K）；范围：间距 6-48、
  斥力 0.1-6、连线 0.4-2.2、向心 0.001-0.012。
- 节点尺寸：`0.75 + 0.55*log10(1+deg)`；电影半径=盒外接圆/2。
- 入场：YEAR_MIN=2008 → YEAR_MAX=2024，INTRO_S=8，相机每 0.7s fitOverview。
- 重置按钮 handler 恢复上述默认值（与 `layout.js BASE_PARAMS` 保持一致，
  别只改一边）。

## 五、验证与 QA

- 调试钩子：`window.__app.stats()` 返回 `{bbox, minClear, budget:{intro,solve,job,target,drag,relax}, view, mode, focus}`；
  `window.__errs` 收集运行时错误；`projectNode(id)` 屏幕投影；`_sim/_graph` 可直捣。
- 无重叠验证：静态布局 minClear ≥ 垫值−1px；滑行/拖拽全程 minClear > 0。
- 可逆性验证（滑条）：位置指纹（9 锚点投影坐标哈希）往返一致。
- 三模式回归：character=10 节点 / chain=4 / overview=76，`__errs` 为空。
- 浏览器 QA 陷阱：harness 会缓存 JS（先 `Network.setCacheDisabled` 再 reload）、
  窗口尺寸每次调用会重置（**用世界坐标验证拖拽，别用屏幕投影**）、
  合成 PointerEvent 需 pointerId≠1 且 isPrimary:false。

## 六、Git 状态

仓库干净。最新提交 `036c903`（拖拽丝滑化）。关键里程碑：
`81f36d8` 2D 重写 → `d3058a0` 五问题批量 → `0cd402a` 确定性求解 →
`d7cc238` 滑行无覆盖 → `036c903` 拖拽丝滑化。

## 七、用户偏好（重要）

- 交互参数改动必须**立即可见、双向可逆**，反感"拉大后拉回无效"。
- 每轮改动后**重启应用让他实际试用**（"让我试用一下"），以 Obsidian 交互体验为参照。
- 以中文交流；交付前必须实际运行验证，报告三段式：改了什么、验证了什么、还差什么。
