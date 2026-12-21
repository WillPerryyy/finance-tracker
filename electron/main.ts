import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as http from 'http';
import * as fs from 'fs';
import { randomBytes } from 'crypto';

let mainWindow: BrowserWindow | null = null;
let backendProcess: ChildProcess | null = null;

const PORT = 8200;
const APP_ORIGIN = `http://localhost:${PORT}`;
const TOKEN_HEADER = 'X-FT-Token';
/**
 * A new secret each launch, shared only with the backend this process starts. The backend refuses
 * any /api request without it, so other programs and web pages can't read or change the data.
 */
const API_TOKEN = randomBytes(32).toString('hex');
/** Links in the app that may open in the user's browser. */
const EXTERNAL_LINKS = ['https://github.com/WillPerryyy/finance-tracker/'];

// ─── Path helpers ────────────────────────────────────────────────────────────

function getProjectRoot(): string {
  // app.isPackaged is true only when running from an installed package (NSIS/DMG).
  // When running via `electron .` from source, it is false.
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app')
    : path.join(__dirname, '..', '..');
}

function getBackendCmd(): { cmd: string; args: string[] } {
  if (app.isPackaged) {
    // Packaged: use the PyInstaller-compiled backend executable.
    const ext  = process.platform === 'win32' ? '.exe' : '';
    const exe  = path.join(process.resourcesPath, 'backend_server', `backend_server${ext}`);
    return { cmd: exe, args: [] };
  }

  // Development / unpackaged: spawn Python and run uvicorn.
  // On Windows, use the 'py' launcher (installed with Python) which reliably
  // finds the correct interpreter even when 'python' points to the Store stub.
  const pyCmd = process.platform === 'win32' ? 'py' : 'python3';
  return {
    cmd: pyCmd,
    args: ['-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', String(PORT)],
  };
}

// ─── Backend management ───────────────────────────────────────────────────────

/**
 * Resolves true once the backend we started answers with our token. Checking a private endpoint,
 * not just /health, means some other program on the port is never mistaken for it.
 */
function waitForBackend(proc: ChildProcess, maxAttempts = 300): Promise<boolean> {
  return new Promise(resolve => {
    let attempts = 0;
    let done = false;
    const finish = (ok: boolean) => { if (!done) { done = true; resolve(ok); } };
    proc.once('exit', () => finish(false));   // e.g. the port is already in use
    const check = () => {
      if (done) return;
      backendRequest('GET', '/api/profiles', undefined, 500)
        .then(res => (res.status === 200 ? finish(true) : retry()))
        .catch(retry);
    };
    const retry = () => {
      if (++attempts >= maxAttempts) { finish(false); return; }
      setTimeout(check, 100);
    };
    check();
  });
}

async function startBackend(dataDir: string): Promise<boolean> {
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
    await new Promise(r => setTimeout(r, 600));
  }

  const { cmd, args } = getBackendCmd();
  // Packaged: resources/app doesn't exist on disk (the app is inside app.asar),
  // and spawn() throws ENOENT if cwd is missing — use the backend's own folder.
  const cwd = app.isPackaged ? path.dirname(cmd) : getProjectRoot();

  // For the packaged backend_server.exe, pass data-dir and port as CLI args.
  // For dev (uvicorn), pass data-dir via env var (DATA_DIR).
  const fullArgs = app.isPackaged
    ? [...args, '--host', '127.0.0.1', '--port', String(PORT), '--data-dir', dataDir]
    : args;

  backendProcess = spawn(cmd, fullArgs, {
    cwd,
    // FT_PARENT_PID: the backend stops itself if this process goes away, even in a crash.
    env: { ...process.env, DATA_DIR: dataDir, FT_API_TOKEN: API_TOKEN, FT_PARENT_PID: String(process.pid) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProcess.stdout?.on('data', d => process.stdout.write(`[backend] ${d}`));
  backendProcess.stderr?.on('data', d => process.stdout.write(`[backend] ${d}`));
  backendProcess.on('error', err => console.error('Backend spawn error:', err));

  return waitForBackend(backendProcess);
}

// ─── Window ───────────────────────────────────────────────────────────────────

function getIconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(getProjectRoot(), 'assets', 'icon.ico');
}

const FAILED_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;background:#1e2a3a;color:#fff;font-family:"Segoe UI",sans-serif}
  body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center}
  h1{font-size:20px;font-weight:600;margin:0} p{margin:0;max-width:460px;line-height:1.5;color:rgba(255,255,255,.75);font-size:14px}
</style></head><body><h1>Finance Tracker couldn’t start</h1>
<p>Another program may be using the connection it needs (port ${PORT}). Close other copies of Finance Tracker, or restart your computer, then open it again. Your data is safe.</p></body></html>`;

const SPLASH_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;background:#1e2a3a;color:#fff;font-family:"Segoe UI",sans-serif}
  body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
  .logo{width:72px;height:72px;border-radius:14px;background:#2563eb;display:flex;align-items:center;
        justify-content:center;font-weight:700;font-size:30px}
  .name{font-size:18px;font-weight:600}
  .bar{width:160px;height:3px;background:rgba(255,255,255,.12);border-radius:2px;overflow:hidden}
  .bar i{display:block;width:40%;height:100%;background:#2563eb;animation:s 1s ease-in-out infinite}
  @keyframes s{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
</style></head><body><div class="logo">FT</div><div class="name">Finance Tracker</div>
<div class="bar"><i></i></div></body></html>`;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    icon: getIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: 'Finance Tracker',
    show: false,                // revealed only after maximize, avoiding a resize flash
    backgroundColor: '#1e2a3a', // matches the nav colour so the flash matches the header
  });

  // Show a splash immediately; the real app loads once the backend answers /health.
  mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(SPLASH_HTML));

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();   // launch full-screen by default
    mainWindow?.show();
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  // The window only ever shows the app. Approved links open in the user's own browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (EXTERNAL_LINKS.some(prefix => url.startsWith(prefix))) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== APP_ORIGIN) event.preventDefault();
  });
}

/** Adds the secret to requests the app's own window makes to its backend, and to nothing else. */
function attachToken(): void {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${APP_ORIGIN}/api/*`] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, [TOKEN_HEADER]: API_TOKEN } });
  });
}

function loadApp(): void {
  mainWindow?.loadURL(APP_ORIGIN);
}

// ─── IPC helpers ─────────────────────────────────────────────────────────────

function backendRequest(method: string, urlPath: string, payload?: object, timeout = 3000): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    const headers: Record<string, string | number> = { [TOKEN_HEADER]: API_TOKEN };
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(body); }
    const req = http.request({ hostname: '127.0.0.1', port: PORT, path: urlPath, method, headers }, res => {
      let data = '';
      res.on('data', d => { data += d; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }); }
        catch { reject(new Error('Invalid JSON')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeout, () => { req.destroy(new Error('Timeout')); });
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const backendGet = async (urlPath: string) => (await backendRequest('GET', urlPath)).body;
const backendPost = async (urlPath: string, payload: object) => (await backendRequest('POST', urlPath, payload)).body;

// Wire IPC handlers — proxy to backend REST API so preload.ts calls work.
ipcMain.handle('profiles:list', async () => {
  try {
    const data = await backendGet('/api/profiles');
    return data.profiles ?? [];
  } catch { return []; }
});

ipcMain.handle('profiles:current', async () => {
  try {
    const data = await backendGet('/api/profiles');
    const activeId = data.active_id;
    return (data.profiles ?? []).find((p: any) => p.id === activeId) ?? null;
  } catch { return null; }
});

ipcMain.handle('profiles:create', async (_event, name: string) => {
  try { return await backendPost('/api/profiles', { name }); }
  catch { return null; }
});

ipcMain.handle('profiles:select', async (_event, id: string) => {
  try { return await backendPost(`/api/profiles/${encodeURIComponent(id)}/activate`, {}); }
  catch { return null; }
});

ipcMain.handle('profiles:delete', async (_event, id: string) => {
  try { return (await backendRequest('DELETE', `/api/profiles/${encodeURIComponent(id)}`)).status === 200; }
  catch { return false; }
});

// ─── App lifecycle ────────────────────────────────────────────────────────────

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  // Single-user app: always use one fixed data directory.
  // - Dev (unpackaged): project's own data/ folder beside the source
  // - Packaged installer: <AppData>/Roaming/Finance Tracker/data/
  const dataDir = app.isPackaged
    ? path.join(app.getPath('userData'), 'data')
    : path.join(getProjectRoot(), 'data');

  // Ensure the data directory exists (first-run for packaged installs).
  fs.mkdirSync(dataDir, { recursive: true });

  // Window (with splash) and backend start in parallel.
  attachToken();
  createWindow();
  if (await startBackend(dataDir)) loadApp();
  else mainWindow?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(FAILED_HTML));
});

app.on('window-all-closed', () => {
  backendProcess?.kill();
  backendProcess = null;
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) { createWindow(); loadApp(); }
});

app.on('will-quit', () => {
  backendProcess?.kill();
  backendProcess = null;
});
