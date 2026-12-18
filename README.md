# MarvelCosmos · 漫威宇宙 3D 可视化

把漫威电影宇宙 (MCU) 变成一张可探索的 **3D 关系网络**：角色是贴着头像照片的圆形头像盘（始终面向相机，彩色描边，大小按出演电影数对数定标），电影是棱形（八面体）节点，系列电影按时间顺序连成链，电影与出演角色之间有线相连。

## 功能

- **3D 网络总览** — 手写力导向布局（斥力 + 弹簧 + 向心引力），33 部电影 · 14 个系列 · 43 位角色；节点大小按出入度对数定标（hub 更醒目，幅度克制）
- **点击角色** → 该角色平滑居中，呈现「出演电影星状网络」，其余节点淡出；右侧滑出 25% 详情面板：经典形象照、名字、籍贯、能力、可点击的出场电影列表
- **点击电影** → 只显示该系列的链状时间线并高亮被点电影（发光线框），详情面板展示简介 + 哔哩哔哩原声版搜索链接 + 可点击的角色列表
- **返回总览** — Esc / 点击空白处 / 底部按钮
- 拖拽旋转 · 滚轮缩放 · 右键平移 · 悬停提示 · 暗色主题 · 星空背景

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

- **原生 JS (ES Modules) + 唯一依赖 three.js (r170)**，渲染层无 Node API，纯 Web 应用；Electron 仅作壳
- three.js 以单文件形式置于 `libs/`（git 内），无 CDN 依赖，离线可用
- 相机控制、力导向布局、射线拾取全部手写，不依赖 three/addons
- 渲染优化：共享几何体、所有连线单次 draw call、像素比封顶 2、加色混合光效、无后处理、淡出完成的节点 `visible=false` 直接跳过绘制
- 头像照片本地打包（`assets/chars/`），运行时零网络请求

## 目录结构

```
marvel-cosmos/
├── main.js            # Electron 主进程
├── index.html         # 界面骨架
├── css/style.css      # 暗色主题 UI
├── js/
│   ├── data.js        # 数据层: 系列/电影/角色 + 关系派生
│   ├── app.js         # 编排: 模式状态机 / 交互 / 主循环
│   ├── graph.js       # 图谱: 节点网格 / 标签 / 连线 / 高亮
│   ├── layout.js      # 3D 力导向物理
│   ├── controls.js    # 自研轨道相机
│   ├── scene.js       # 渲染器 / 灯光 / 星空
│   └── panel.js       # 右侧详情面板
├── libs/              # three.module.min.js (r170, vendored)
├── assets/chars/      # 角色头像 (240px 球体贴图 + 640px 详情大图)
└── tools/fetch_images.py  # 头像抓取脚本 (Wikipedia REST API)
```

## 数据与图片版权

- 电影/角色资料为公开常识整理，仅供个人学习娱乐，与漫威/迪士尼无关联
- 角色照片抓取自 Wikipedia (Wikimedia Commons)，各图来源见 `assets/chars/manifest.json`，版权归原作者所有
- 哔哩哔哩按钮跳转到 B 站搜索页（“原声”关键词），影片版权归发行方所有

## Roadmap

- [ ] 电影节点贴上海报纹理
- [ ] 搜索框 / 节点过滤
- [ ] 打包发布 (electron-builder)
- [ ] 更多电影与剧集 (Disney+ 剧集系列)
