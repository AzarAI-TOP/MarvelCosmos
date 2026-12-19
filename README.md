# MarvelCosmos · 漫威宇宙 2D 关系网络

把漫威电影宇宙 (MCU) 变成一张可探索的 **2D 关系网络**（Obsidian Graph View 风格 + Tokyo Night 配色）：角色是圆形头像盘（照片圆形裁剪，大小按出演电影数对数定标），电影是内嵌片名的圆角矩形卡片，系列电影按时间顺序连成链，电影与出演角色之间有线相连。

## 功能

- **2D 网络总览** — 手写力导向布局（斥力 1/r + 弹簧 + 向心引力 + 半径感知碰撞分离），33 部电影 · 14 个系列 · 43 位角色；启动时节点从中心按上映年份逐个浮现，"绽放"成完整布局（Obsidian 式开场，相机跟随拉远）
- **点击角色** → 该角色平滑居中，呈现「出演电影星状网络」，其余节点淡出；右侧滑出 25% 详情面板：经典形象照、名字、籍贯、能力、可点击的出场电影列表
- **点击电影** → 只显示该系列的链状时间线并高亮被点电影（呼吸边框 + 光晕），详情面板展示简介 + 哔哩哔哩原声版搜索链接 + 可点击的角色列表
- **点击同一节点** → 平滑 undo 逐级返回（链 → 角色 → 总览）
- **左下角布局参数卡片** — 节点间距 / 斥力 / 连线长度 / 向心力四个滑条，改动即触发图形重排动画（确定性求解目标 + 临界阻尼弹簧滑行，Obsidian 式实时跟随手感），可一键复位
- **Obsidian 式交互** — 拖拽节点甩动、拖拽空白平移、滚轮缩放（以光标为锚点）、悬停提示、角色标签随缩放显现
- 返回总览：Esc / 点击空白处 / 底部按钮

## 运行

### 桌面版 (Electron)

```bash
npm install          # 国内网络可加: --registry=https://registry.npmmirror.com
npm start
```

Electron 二进制下载慢时设置镜像：
```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

### 浏览器版（开发调试）

```bash
npm run browser      # 即 python -m http.server 8787
# 打开 http://localhost:8787
```

## 技术栈与优化

- **纯原生 JS (ES Modules)，零运行时依赖**——渲染层为 Canvas 2D；Electron 仅作壳
- 力导向布局、视口相机（平移/缩放/缓动）、拾取全部手写
- 渲染优化：头像盘一次性预渲染为离屏 canvas（每帧仅 drawImage）、片名宽度缓存在节点上、线宽字号屏幕恒定、像素比封顶 2、淡出完成的节点跳过绘制
- 布局优化：弹簧静止长度按两端节点实际尺寸自适应（长片名卡片不重叠）；半径感知碰撞分离（d3-collide 思路）保证任意两节点净间距，枢纽节点（复联 3/4 等 25+ 连接）也不会被弹簧网压塌
- 头像照片本地打包（`assets/chars/`），运行时零网络请求
- 参数可调：`tools/tune_layout.js` 离线模拟调参，滑条实时微调

## 目录结构

```
marvel-cosmos/
├── main.js            # Electron 主进程 (单实例锁 + 外链系统浏览器)
├── index.html         # 界面骨架 (CSP)
├── css/style.css      # Tokyo Night 暗色主题 UI
├── js/
│   ├── data.js        # 数据层: 系列/电影/角色 + 关系派生
│   ├── app.js         # 编排: 模式状态机 / 交互 / 滑条 / 主循环
│   ├── graph2d.js     # 图谱: 头像盘 / 电影卡片 / 连线 / 高亮
│   ├── layout.js      # 2D 力导向物理 (斥力+弹簧+向心+碰撞分离)
│   ├── view.js        # 2D 视口: 平移 / 缩放 / 平滑过渡
│   └── panel.js       # 右侧详情面板
├── assets/chars/      # 角色头像 (320px, 本地打包)
├── assets/covers/     # 电影封面 (B 站, 本地打包)
└── tools/
    ├── fetch_images.py   # 头像抓取脚本 (Wikipedia REST API)
    ├── fetch_covers.py   # 封面抓取脚本 (B 站 WBI 签名)
    └── tune_layout.js    # 布局离线调参工具
```

## 数据与图片版权

- 电影/角色资料为公开常识整理，仅供个人学习娱乐，与漫威/迪士尼无关联
- 角色照片抓取自 Wikipedia (Wikimedia Commons)，版权归原作者所有（抓取脚本 `tools/fetch_images.py`，已有图片来源记录在 `assets/chars/manifest.json`，未记录的是复用缓存文件）
- 哔哩哔哩按钮跳转到 B 站搜索页（“原声”关键词），影片版权归发行方所有

## Roadmap

- [ ] 搜索框 / 节点过滤
- [ ] 打包发布 (electron-builder)
- [ ] 更多电影与剧集 (Disney+ 剧集系列)
