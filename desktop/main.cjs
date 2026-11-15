const { app, BrowserWindow, shell, session } = require('electron');
const path = require('node:path');

const APP_URL = process.env.MCONNECT_DESKTOP_URL || 'https://mconnect-app.keysire.com/';
const APP_ORIGIN = new URL(APP_URL).origin;
const GOOGLE_AUTH_ORIGIN = 'https://accounts.google.com';

function isTrustedAppUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === APP_ORIGIN;
  } catch {
    return false;
  }
}

function openExternalUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'mailto:') {
      void shell.openExternal(url.toString());
    }
  } catch {
    // Ignore malformed or unsupported external URLs.
  }
}

function getOfflinePageUrl() {
  const retryUrl = JSON.stringify(APP_URL).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MConnect is offline</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f7fafc; color: #14241d; font-family: Segoe UI, Arial, sans-serif; }
    main { width: min(100%, 420px); padding: 36px 30px; border: 1px solid #dce8e0; border-radius: 20px; background: white; text-align: center; box-shadow: 0 14px 40px #06452f12; }
    .icon { width: 62px; height: 62px; margin: 0 auto 20px; display: grid; place-items: center; border-radius: 50%; background: #e9f7ef; color: #087443; font-size: 28px; }
    h1 { margin: 0 0 10px; font-size: 24px; }
    p { margin: 0; color: #586960; font-size: 15px; line-height: 1.55; }
    button { margin-top: 24px; min-width: 130px; padding: 12px 20px; border: 0; border-radius: 10px; background: #087443; color: white; font-size: 15px; font-weight: 700; cursor: pointer; }
    button:disabled { opacity: .7; cursor: wait; }
  </style>
</head>
<body>
  <main>
    <div class="icon" aria-hidden="true">⌁</div>
    <h1>You’re offline</h1>
    <p>MConnect couldn’t connect. Check your internet connection, then try again.</p>
    <button id="retry" type="button" onclick="retryConnection()">Retry</button>
  </main>
  <script>
    const appUrl = ${retryUrl};
    function retryConnection() {
      const button = document.getElementById('retry');
      button.disabled = true;
      button.textContent = 'Connecting…';
      window.location.href = appUrl;
    }
    window.addEventListener('online', retryConnection, { once: true });
  </script>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    autoHideMenuBar: true,
    backgroundColor: '#f7fafc',
    icon: path.join(__dirname, 'resources', 'mconnect.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('data:text/html')) return { action: 'allow' };
    if (isTrustedAppUrl(url) || url.startsWith(`${GOOGLE_AUTH_ORIGIN}/`)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
          }
        }
      };
    }

    openExternalUrl(url);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('data:text/html')) return;
    if (isTrustedAppUrl(url) || url.startsWith(`${GOOGLE_AUTH_ORIGIN}/`)) return;
    event.preventDefault();
    openExternalUrl(url);
  });

  window.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || window.isDestroyed()) return;
    void window.loadURL(getOfflinePageUrl());
  });

  void window.loadURL(APP_URL).catch(() => {
    if (!window.isDestroyed()) void window.loadURL(getOfflinePageUrl());
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    let requestingOrigin = '';
    try {
      requestingOrigin = new URL(details.requestingUrl || webContents.getURL()).origin;
    } catch {
      callback(false);
      return;
    }

    const allowed = requestingOrigin === APP_ORIGIN && ['media', 'notifications'].includes(permission);
    callback(allowed);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
