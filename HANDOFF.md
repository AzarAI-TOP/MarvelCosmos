# MarvelCosmos 项目交接文档（Agent-Coder）

> 本文件由 default profile 编写、2026-12-19 交接；同日 review 后同步更新。
> 再动代码前请先读本文件与技能 `threejs-electron-apps`（已同步到本 profile 的 skills）。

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

- 重启约定：**先 `taskkill /F /IM electron.exe`（单斜杠）再启动**，用户明确要求
  "关旧的、开新的"由 Agent 自己完成。（本机 git-bash 的 MSYS 路径转换是关闭的，
  `//F` 会原样传给 taskkill 报"无效参数"；`kill`/`taskkill` 都按 Windows 单斜杠写）
- Electron 在本机安装如失败：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。
- 启动日志里的 starship.exe PermissionDenied 警告与本项目无关，忽略。

## 三、文件地图

| 文件 | 职责 |
|---|---|
| `main.js` | Electron 主进程（含单实例锁） |
| `index.html` | CSP（`default-src 'self'`）、HUD、左下角滑条卡片、hint |
| `js/data.js` | 33 电影 / 14 系列 / 43 角色静态数据 |
| `js/graph2d.js` | 2D 节点构建/渲染：角色=圆形头像盘、电影=圆角矩形卡片内嵌片名 |
| `js/layout.js` | 力导向 `Sim`：mulberry32 种子随机、`reseed(seed)`、`reset(spread)`、`warm(steps,h)`、可重入 `collide()`（含 `COLLIDE_PUSH_CAP`） |
| `js/view.js` | 2D 视图变换（用 `window.innerWidth/innerHeight`，显式设 canvas 尺寸） |
| `js/panel.js` | 右侧详情面板（电影用 B 站封面 + 系列色渐变兜底） |
| `js/app.js` | 编排核心：模式状态机、确定性求解管道、滑条、拖拽、入场动画、hover 暗化 |
| `css/style.css` | Tokyo Night 暗色样式 |
| `tools/fetch_images.py` | 角色头像离线抓取（Wikipedia REST API，单图 320px；43 人中 41 人有图） |
| `tools/fetch_covers.py` | B 站封面离线抓取（WBI 签名，33/33 已抓完，一般不用再跑） |
| `tools/tune_layout.js` | 2D 布局离线调参 |
| `assets/chars/` `assets/covers/` | 本地图片（+manifest.json），零网络 |

## 四、核心系统（都是踩坑踩出来的，勿乱动）

### 1. 确定性求解管道（滑条）
- **基准布局 baseLayout**：入场物理与求解器同种子同初值（`sim` 与 `layoutSim`
  都是 seed 42 + `reset(6)`）→ 入场 700 步 = 求解暖机阶段；入场结束后求解器从
  入场终态 (pos+vel) 继续 300 步 @0.08 + 碰撞清扫（<0.1px，上限 40 遍）得到
  `baseLayout` = 默认参数布局（= 种子 42 全场求解的终态）。
- **参数变化 = 从 baseLayout 松弛**：复制 baseLayout 位置（速度清零）、套用当前
  参数 → `layoutSim.warm(300, 0.08)`（分块 75 步/帧）+ 碰撞清扫。`reseed(42)` 保证
  同参数 → 同一布局；默认参数直接发布 `baseLayout`（无需求解）。目标随参数连续变化
  （相邻参数差几十 px）。PITFALL: 不要退回"每个参数从 reset(6) 全场重解"——
  该力导向系统对参数混沌（间距 16→17 目标整体错位 1200px，最近邻仅 4/76 相同），
  目标位移上千 px，弹簧滑行在硬碰撞下到不了（永久卡在途中 ~700px、minClear 15.0）。
- **分块跨帧执行**：求解状态机 `solveJob`（warm→sweep），每帧只跑 ~4ms，不阻塞渲染。
- **临界阻尼弹簧追踪目标**（K=20, τ≈0.22s, 速度上限 350px/s）：
  `v += (target−pos)·K·dt; v *= e^(−2√K·dt); pos += v·dt`。
  不用 easeOutCubic 补间重启（顿挫），不用指数平滑（太快，用户嫌不丝滑）。
- **滑行防覆盖**：积分按 ≤16ms 子步长切分，每子步顺序：
  弹簧加速 → `contactDamp()`（仅对已侵入接触带 d < r1+r2+pad 的节点对清零
  双方接近速度，必须在位置积分之前）→ 位置积分 → `collide()` 兜底；帧末再加
  收敛清扫循环（collide + 违规检查直至 <1px，上限 8 遍）。
  PITFALL: contactDamp 不要加"提前带"（曾用 6px）——大节点（半径 100+）会被
  邻居群卡住 → 极限环，永不收敛（残余 1~7px、目标永不释放、每帧空转物理）。
- **停滞收尾**：目标要求两节点互换位置时，硬碰撞下互顶死锁（残余几十 px 不再减少）。
  进度 0.6s 无改善（<0.3px）即 `layoutTarget = null`，保留当前合法布局（无重叠）。
  实测：单项滑条跳变 1.5~3s 收尾、minClear ≥ pad−1；多数往返能精确回到
  baseLayout（≤0.2px），死锁路径停在距目标 ~50px 内的合法布局（不要求精确可逆）。
- 节流 120ms；`finishSolve` 在拖拽进行中不发布目标。

### 1b. 主循环（rAF 单链 + 看门狗）
- `frame()` 每次只续期一个 rAF；看门狗（setInterval 50ms，距上次 >100ms）**直接
  调用 `run()` 不续期 rAF**。旧写法 `loop()` 里无条件 `requestAnimationFrame(loop)`，
  rAF 被节流时每个看门狗 tick 都叠加一条新 rAF 链（回调数越积越多）。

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
- 离开总览时记录位置快照 `overviewSnapshot`（滑行中则取 layoutTarget）；返回总览
  时把被聚焦模式移动过的节点直接复位（>0.5px 的），opacity 置 0 随其余节点淡入
  —— 位移可达数百 px，弹簧滑行会被邻居卡住，不能复用滑行。
- hover 暗化只在 overview 生效：`hoverFocusSet = mode==='overview' ? 集合 : null`，
  进入聚焦模式清空。否则聚焦模式会沿用总览的过期悬停集合，把可见的时间线卡片暗成 0.15。
- pointerdown 只认左键（`e.button === 0`）并 `setPointerCapture`（try/catch，合成
  事件无活动指针）；`pointercancel` 释放被拖节点并给 `dragRelax`（否则拖出窗口松手会永久 pin）。

### 4. 关键常数
- seed=42；滑条默认：节点间距 16（COLLIDE_PAD）、斥力 1.0（REPULSION 60, 1/r 衰减）、
  连线长度 1.0（REST_MUL）、向心力 0.006（CENTER_K）；范围：间距 6-48、
  斥力 0.1-6、连线 0.4-2.2、向心 0.001-0.012。
- 节点尺寸：`0.75 + 0.55*log10(1+deg)`；电影半径=盒外接圆/2。
- 入场：YEAR_MIN=2008 → YEAR_MAX=2024，INTRO_S=8，相机每 0.7s fitOverview。
- 重置按钮 handler 用 `Object.assign(sim.p, BASE_PARAMS)`；sliderMeta 默认值也取自
  `BASE_PARAMS`（单一来源，别在 app.js 里硬编码数字）。
- 图片资源：`assets/chars/*_hero.jpg` 与头像逐字节相同，已删除；data.js 不再有
  `hero` 字段，面板直接用 `c.img`（320px 头像）。

### 5. 界面 / 导航 (UI 评审轮, 2026-12-20)
- **取景避让固定控件** `fitClear(geoms, pad, dur, maxS)` (app.js): 传入每个可见节点的世界盒
  `{x,y,w,h}` (焦点模式用 target + `graph.extent(n, ext, true)` 最终尺寸), 先按包围盒算 s,
  再逐盒检查是否与 `chromeRects()` (HUD / 参数卡 / 返回按钮 / 面板) 相交 → 绕中心 ×0.95
  缩小, 最多 14 次。只查真实节点盒, 不查聚合包围盒 (星环四角是空的, 查 bbox 会白缩 30%)。
  三处取景 (fitCharacter / fitChain / fitOverview) 都走它; 聚焦模式 `maxS = FOCUS_MAX_S = 1.35`。
  PITFALL: `updateUI()` 必须先于 fit 调用 (面包屑宽度、settings 显隐决定 chrome 矩形)。
- **聚焦模式卡片封顶** `CARD_CAP_FOCUS = 1.15` → `graph.setCardCap(cap)`; `cardSf(n, final)`
  统一用于 drawMovie / extent / pick。`STAR_CHAR_SCALE = 1.75` 聚焦角色放大 (星状模式主角)。
- **光晕绘制顺序**: `drawHighlight` 在节点循环之前 (光晕在下, 不洗头像/标签); 0 级标签
  (聚焦/悬停) 下移 `LABEL_GAP + 7px` 让开外圈光环。电影光晕半径 `max(w,h)*0.6 + h*0.9`
  (原 1.35*max 贴屏幕边会被裁)。
- **标签分级避让** `planLabels` (graph2d.js): 屏幕像素空间贪心 —— 0 级 聚焦/悬停节点, 1 级
  悬停邻居 (来自 app 传入的 hoverFocusSet), 2 级其余按 sizeFactor 降序; 1/2 级与电影卡片、
  已放标签、其他角色圆盘 AABB 相交即弃; 标签 alpha = n.drawDim (悬停暗化时同步变淡)。
  字号 11px 屏幕恒定, `labelW` 建图时按 11px 量好缓存。不再用 `view.s > 0.65` 悬崖阈值。
- **环色语义**: 角色头像环色 = `debutRingColor()` 首次登场系列色 (fallback #8a93b8), 替代
  原 `RING_COLORS[i % 8]` 装饰色; 图例注记 + 14 个系列色块 (`#series-legend`, 点击 →
  `enterChain(该系列首部)`), 只在总览显示。
- **面包屑** `#focus-chip` 改为 `<nav>`: `总览 › 角色 › 电影` 每级 `.crumb` 按钮 (`jumpTo(stackIdx)`
  截断 undoStack), 当前层 `.crumb-cur` + `.crumb-meta` 数量。总览清空 `replaceChildren()` +
  `hidden`; CSS 必须有 `#focus-chip[hidden]{display:none}` (ID 规则压过 UA `[hidden]`)。
- **快速切换器** `#quick` (Ctrl+K / `/`): `quickIndex` = 角色 (cn/alias/en) + 电影 + 系列,
  `fuzzyScore` 完全>前缀>包含>子序列, 空查询给 3 角色 + 3 电影 + 2 系列; ↑↓/Enter/Esc,
  Enter 判断 `!e.isComposing && keyCode!==229`; 打开时 canvas 快捷键让位 (Escape 只关面板)。
  QA: `__app.search(q)` / `__app.quick()` / `openQuick()` / `closeQuick()`。
- **模式化 HUD** `updateUI()`: 聚焦模式隐藏 `#settings`/`.legend-notes`/`#series-legend`, 显示
  面包屑 + `#reset`; `#hint` 文案按模式切换 (总览/聚焦两套), CSS `max-width: calc(50vw - 120px)`
  + ellipsis 保证最小窗口 (1080) 下不与居中按钮相撞 (实测 hint 右缘 436 < 按钮左缘 481)。
- **QA 新字段** `stats()` 增加 `labels` (已放标签数)、`cardMax` (最大卡片屏幕宽 px)、
  `chromeOverlaps` (可见节点盒∩控件矩形数量, 应恒为 0)。`minClear` 仍按 n.radius 算, 聚焦模式
  半径未按 cap 缩, 与视觉无关 —— 焦点模式找视觉重叠用 AABB 探针 (见验证记录)。
- 三窗口实测 (1500×940 / 1440×900 / 1080×680): 三模式 chromeOverlaps 全 0; tony 星状
  s=1.35/1.22/0.75, cardMax 258/233/143 (旧: 363px@1.39); overview 标签 23/21/14 个无重叠
  (旧: 43 个互相叠字 / 1080 下一个不显示); 悬停 1 跳邻居高亮 + 其余 0.15 正常; 滑条
  16→30→复位 minClear 30→16 收敛; 拖拽/同节点 undo (maxPosDelta 0) / Esc 全部通过。

## 五、验证与 QA

- 调试钩子：`window.__app.stats()` 返回 `{bbox, minClear, budget:{intro,solve,job,target,drag,relax}, view, mode, focus}`；
  `window.__errs` 收集运行时错误（在模块最前注册，覆盖初始化期）；`projectNode(id)` 屏幕投影；`_sim/_graph` 可直捣。
- 无重叠验证：静态布局 minClear ≥ 垫值−1px；滑行/拖拽全程 minClear > 0。
- 滑条收敛验证：跳变/拖动后 `stats().budget.target` 应在 ~1-3.5s 内变回 false
  （停滞收尾兜底 0.6s）；单项跳变实测 1.4-2.7s、极端累积序列 ≤6s。往返可逆性只在
  无死锁路径上精确（≤0.2px），死锁路径停在 ~50px 内的合法布局。
- 三模式回归：overview=76 节点；character=聚焦角色+其出演电影（如 tony=10）；
  chain=该系列电影（如复仇者联盟=4）；`__errs` 为空；undo 返回 overview 后
  `visibleNodes=76`、位置与进入前一致（快照复位，实测 maxPosDelta 0）、minClear ≥ pad−1。
- 浏览器 QA 陷阱：harness 会缓存 JS（先 `Network.setCacheDisabled` 再 reload）、
  窗口尺寸每次调用会重置（**用世界坐标验证拖拽，别用屏幕投影**）、
  合成 PointerEvent 需 pointerId≠1 且 isPrimary:false；新开 browser session 的窗口
  可能被节流（rAF 几乎不跑、帧数极低）→ 计时类 QA 用默认 session。

## 六、Git 状态

仓库干净。最新提交见 `git log -1`（本次 review：滑条求解连续化 + 滑行收敛修复 +
悬停/指针/主循环修复 + 资源去重）。关键里程碑：`81f36d8` 2D 重写 →
`d3058a0` 五问题批量 → `0cd402a` 确定性求解 → `d7cc238` 滑行无覆盖 →
`036c903` 拖拽丝滑化 → 本次 review 修复。

## 七、用户偏好（重要）

- 交互参数改动必须**立即可见、滑回即回**（反感"拉大后拉回无效"；不要求像素级一致）。
- 每轮改动后**重启应用让他实际试用**（"让我试用一下"），以 Obsidian 交互体验为参照。
- 以中文交流；交付前必须实际运行验证，报告三段式：改了什么、验证了什么、还差什么。
