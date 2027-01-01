'use strict';

const path = require('path');
const os = require('os');
const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  shell,
  powerSaveBlocker,
  session
} = require('electron');

const IS_SMOKE = process.env.CUEDECK_SMOKE === '1';

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (IS_SMOKE) {
  app.setPath('userData', path.join(os.tmpdir(), 'cuedeck-smoke-' + Date.now()));
}

const gotLock = IS_SMOKE ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let quitting = false;

function runInPage(expr) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.executeJavaScript(expr, true).catch(function (err) {
    console.error('Menu action failed:', err);
  });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [];

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    });
  }

  template.push({
    label: 'File',
    submenu: [
      {
        label: 'Show Library…',
        accelerator: 'CmdOrCtrl+O',
        click: function () { runInPage('window.CueDeck && window.CueDeck.openLibrary()'); }
      },
      {
        label: 'Save As New Show…',
        accelerator: 'CmdOrCtrl+Shift+S',
        click: function () { runInPage('window.CueDeck && window.CueDeck.saveAsNewShow()'); }
      },
      { type: 'separator' },
      {
        label: 'Export Current Show…',
        accelerator: 'CmdOrCtrl+E',
        click: function () { runInPage('window.CueDeck && window.CueDeck.exportCurrentShow()'); }
      },
      {
        label: 'Import Show…',
        accelerator: 'CmdOrCtrl+I',
        click: function () { runInPage('window.CueDeck && window.CueDeck.importShow()'); }
      },
      ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }])
    ]
  });

  // Edit menu required so standard shortcuts work inside text fields on macOS
  template.push({
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' }
    ]
  });

  // Cue menu (no accelerator on GO so Enter stays handled cleanly by the renderer)
  template.push({
    label: 'Cue',
    submenu: [
      {
        label: 'GO (Fire Standby Cue)',
        click: function () { runInPage('window.CueDeck && window.CueDeck.go()'); }
      },
      { type: 'separator' },
      {
        label: 'Soundcheck Toolkit…',
        accelerator: 'CmdOrCtrl+K',
        click: function () { runInPage('window.CueDeck && window.CueDeck.openSoundcheck()'); }
      }
    ]
  });

  // Intentionally NO reload accelerators (no Ctrl+R / Cmd+R / F5) to protect live shows
  template.push({
    label: 'View',
    submenu: [
      {
        label: 'Deck View',
        accelerator: 'CmdOrCtrl+1',
        click: function () { runInPage("window.CueDeck && window.CueDeck.setView('deck')"); }
      },
      {
        label: 'GO View (Teleprompter)',
        accelerator: 'CmdOrCtrl+2',
        click: function () { runInPage("window.CueDeck && window.CueDeck.setView('go')"); }
      },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      { type: 'separator' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { role: 'resetZoom' },
      { type: 'separator' },
      {
        label: 'Toggle Developer Tools',
        accelerator: 'CmdOrCtrl+Shift+I',
        click: function () {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.toggleDevTools();
          }
        }
      }
    ]
  });

  template.push({
    label: 'Window',
    role: 'windowMenu'
  });

  template.push({
    label: 'Help',
    submenu: [
      {
        label: 'About CueDeck',
        click: function () {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'About CueDeck',
            message: 'CueDeck v' + app.getVersion(),
            detail: 'Offline keyboard-driven live theatre sound cue desk.\nMusic, smooth fades, SFX, live effects & multi-show library.'
          });
        }
      }
    ]
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#111114',
    title: 'CueDeck',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  const indexPath = path.join(__dirname, '..', 'index.html');
  mainWindow.loadFile(indexPath);

  mainWindow.once('ready-to-show', function () {
    if (!IS_SMOKE) {
      mainWindow.show();
    }
  });

  // Security: deny popups; open http(s) links in external browser
  mainWindow.webContents.setWindowOpenHandler(function (details) {
    if (/^https?:\/\//i.test(details.url)) {
      shell.openExternal(details.url);
    }
    return { action: 'deny' };
  });

  // Prevent accidental navigation away from the local app
  mainWindow.webContents.on('will-navigate', function (event, url) {
    if (!url.startsWith('file://') || url.indexOf('index.html') === -1) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
      }
    }
  });

  // Confirm before quitting during a show
  mainWindow.on('close', function (event) {
    if (IS_SMOKE || quitting) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Quit CueDeck?',
      message: 'Quit CueDeck?',
      detail: 'Any playing sound will stop.'
    });
    if (choice === 0) {
      quitting = true;
    } else {
      event.preventDefault();
    }
  });

  if (IS_SMOKE) {
    const errors = [];
    mainWindow.webContents.on('console-message', function (_event, level, message) {
      // Support both Electron older (level=3) and newer (level='error') signatures
      if (level === 3 || level === 'error') {
        errors.push(String(message));
      }
    });

    mainWindow.webContents.once('did-finish-load', function () {
      setTimeout(function () {
        const script = `(async () => {
          const s0 = CueDeck.getState();
          await CueDeck.createShow('Theatre 1', { open: false });
          await CueDeck.createShow('Theatre 2', { open: false });
          const shows = await CueDeck.listShows();
          const t1 = shows.find(s => s.name === 'Theatre 1');
          const t2 = shows.find(s => s.name === 'Theatre 2');
          await CueDeck.openShow(t1.id, { skipConfirm: true });
          const a = CueDeck.getState().currentShowId;
          await CueDeck.openShow(t2.id, { skipConfirm: true });
          const b = CueDeck.getState().currentShowId;
          return {
            initialShow: s0.settings.showName,
            count: shows.length,
            opened1: a === t1.id,
            opened2: b === t2.id,
            hasGo: typeof CueDeck.go === 'function',
            switcher: document.getElementById('show-switcher-btn').textContent.trim()
          };
        })()`;
        mainWindow.webContents.executeJavaScript(script, true).then(function (result) {
          console.log('SMOKE_RESULT ' + JSON.stringify(result) + ' ERRORS ' + JSON.stringify(errors));
          const ok = result && result.count >= 3 && result.opened1 && result.opened2 &&
            result.hasGo && result.switcher.indexOf('Theatre 2') !== -1 && errors.length === 0;
          app.exit(ok ? 0 : 1);
        }).catch(function (err) {
          console.log('SMOKE_RESULT null ERRORS ' + JSON.stringify(errors.concat([String(err)])));
          app.exit(1);
        });
      }, 1500);
    });
  }
}

app.on('second-instance', function () {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(function () {
  powerSaveBlocker.start('prevent-app-suspension');

  session.defaultSession.on('will-download', function (_event, item) {
    item.setSaveDialogOptions({
      title: 'Export Show',
      filters: [{ name: 'CueDeck Show', extensions: ['cuedeck'] }]
    });
  });

  buildMenu();
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
