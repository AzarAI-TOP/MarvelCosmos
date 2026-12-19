// ============================================================
// MarvelCosmos — Electron 主进程
// 渲染层为纯 Web (无 Node 依赖), 打开外部链接交给系统浏览器
// ============================================================
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');

// 单实例锁: 防止重复启动多个实例争抢缓存目录
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  function createWindow() {
    const win = new BrowserWindow({
      width: 1500,
      height: 940,
      minWidth: 1080,
      minHeight: 680,
      backgroundColor: '#1a1b26',
      autoHideMenuBar: true,
      title: 'MarvelCosmos · 漫威宇宙 2D 关系网络',
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    win.once('ready-to-show', () => win.show());
    win.loadFile(path.join(__dirname, 'index.html'));

    // 外部链接 (如哔哩哔哩) 用系统浏览器打开
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });
  }

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
