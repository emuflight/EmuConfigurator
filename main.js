const { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Register signal handlers at the very top to catch Ctrl+C/SIGTERM before anything else.
// In dev mode (yarn dev), these ensure the process exits without leaving
// zombie processes that hold stale single-instance lock files.
process.on('SIGINT', () => {
  console.log('SIGINT received, quitting...');
  if (app) {
    app.quit();
    // Fallback: force-exit after 2s if app.quit() does not terminate the process
    setTimeout(() => process.exit(0), 2000).unref();
  } else {
    process.exit(0);
  }
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received, quitting...');
  if (app) {
    app.quit();
    setTimeout(() => process.exit(0), 2000).unref();
  } else {
    process.exit(0);
  }
});

// Fallback: if the process is about to exit for any reason, log it
process.on('exit', (code) => {
  console.log(`[main.js] Process exiting with code ${code}`);
});

let mainWindow = null;

function safeSendToRenderer(sender, channel, ...args) {
  if (!sender || sender.isDestroyed()) {
    return false;
  }

  try {
    sender.send(channel, ...args);
    return true;
  } catch (e) {
    if (!e.message || !e.message.includes('Object has been destroyed')) {
      console.error(`main.js: error sending ${channel} to renderer:`, e.message);
    }
    return false;
  }
}

function getWindowIconPath() {
  const iconCandidatesByPlatform = {
    linux: [
      path.join(__dirname, 'assets', 'linux', 'icon', 'emu_icon_128.png'),
      path.join(__dirname, 'src', 'images', 'emu_icon_128.png'),
      path.join(__dirname, 'dist', 'images', 'emu_icon_128.png'),
    ],
    win32: [
      path.join(__dirname, 'src', 'images', 'emu_icon.ico'),
      path.join(__dirname, 'dist', 'images', 'emu_icon.ico'),
    ],
    darwin: [
      path.join(__dirname, 'assets', 'osx', 'app-icon.icns'),
    ],
  };

  const candidates = iconCandidatesByPlatform[process.platform] || [];
  for (const iconPath of candidates) {
    if (fs.existsSync(iconPath)) {
      // On Linux, BrowserWindow's icon option requires a real filesystem path;
      // it cannot read from inside an asar archive. nativeImage.createFromPath()
      // reads the PNG data into memory within Electron's process (asar-aware),
      // so passing the nativeImage object to BrowserWindow works in both dev
      // and packaged (.deb) modes.
      if (process.platform === 'linux') {
        const img = nativeImage.createFromPath(iconPath);
        if (!img.isEmpty()) {
          return img;
        }
        continue;
      }
      return iconPath;
    }
  }

  return undefined;
}

// Build modes (set by npm scripts in package.json):
//   'dev'           - `yarn dev` sets NODE_ENV=development → devtools menu item (no auto-open)
//   'dev-release'   - `yarn make:debug` sets EMUCFG_BUILD_MODE=dev-release → all menu items including toggle devtools
//   'release'       - `yarn make` (default) → all menu items except toggle devtools (inspect only)
function getBuildMode() {
  if (process.env.NODE_ENV === 'development') { return 'dev'; }
  try {
    // electron-forge extraMetadata bakes buildMode into the packaged package.json
    return require('./package.json').buildMode || 'release';
  } catch (e) {
    return 'release';
  }
}

function setupMenu(buildMode) {
  // Show Developer Tools menu item for dev and dev-release; hide only for release
  const showDevTools = buildMode !== 'release';
  const template = [
    ...(process.platform === 'darwin' ? [{
      label: app.name,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }]
    }] : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        {
          label: 'Actual Size',
          accelerator: 'CmdOrCtrl+0',
          click: () => {
            const w = BrowserWindow.getFocusedWindow();
            if (w) { applyZoom(w, DEFAULT_ZOOM_LEVEL); }
          }
        },
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+Plus',
          click: () => {
            const w = BrowserWindow.getFocusedWindow();
            if (w) { applyZoom(w, _currentZoom + 1); }
          }
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            const w = BrowserWindow.getFocusedWindow();
            if (w) { applyZoom(w, _currentZoom - 1); }
          }
        },
        ...(showDevTools ? [
          { type: 'separator' },
          { role: 'toggleDevTools', label: 'Toggle Developer Tools' },
          // Hidden duplicate: a MenuItem accelerator replaces the role's default (Ctrl+Shift+I)
          // rather than adding to it, so F12 needs its own item. Menu accelerators dispatch at
          // the native window level, unlike before-input-event, so this toggles reliably even
          // once DevTools itself has keyboard focus.
          { role: 'toggleDevTools', visible: false, accelerator: 'F12' }
        ] : [])
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        {
          label: 'Maximize',
          click: () => {
            const win = BrowserWindow.getFocusedWindow();
            if (win && !win.isDestroyed()) {
              if (win.isMinimized()) {
                win.restore();
              }
              if (!win.isMaximized()) {
                win.maximize();
              }
            }
          },
        },
        {
          label: 'Restore Window Size',
          click: () => {
            const win = BrowserWindow.getFocusedWindow();
            resetWindowToPreferredBounds(win);
          },
        },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'EmuFlight Documentation',
          click: async () => {
            await shell.openExternal('https://github.com/emuflight/EmuFlight/wiki');
          }
        },
        {
          label: 'EmuFlight GitHub',
          click: async () => {
            await shell.openExternal('https://github.com/emuflight');
          }
        },
        {
          label: 'EmuFlight Discord',
          click: async () => {
            await shell.openExternal('https://discord.gg/BWqgBg3');
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Window size constraints
const MIN_WINDOW_WIDTH = 1024;
const MIN_WINDOW_HEIGHT = 550;
const PREFERRED_WINDOW_WIDTH = 1700;
const PREFERRED_WINDOW_HEIGHT = 1080;
const MIN_VISIBLE_HORIZONTAL_OVERLAP = 200; // px required on-screen so the user can grab/move the window
const MIN_TITLE_BAR_GRAB_HEIGHT = 30;       // px of title bar that must be within the workArea

// Zoom level persistence
const CONFIG_DIR = path.join(app.getPath('userData'), 'config');
const APP_CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');  // unified config: zoom, lastDialogFolder, etc.
const DEFAULT_ZOOM_LEVEL = 0; // Ctrl+0 actual size
const MIN_ZOOM_LEVEL = -9;
const MAX_ZOOM_LEVEL = 9;

// Maps a renderer-supplied dialogId to its own remembered-folder config key. An id not listed
// here (or omitted) falls back to 'lastDialogFolder'. loadConfig/saveConfig derive their
// whitelist from FOLDER_MEMORY_KEYS below, so adding a bucket here is the only step required.
// Null-prototype so a dialogId like 'toString' or 'constructor' can't resolve to an inherited
// Object.prototype member instead of falling through to the shared key.
const DIALOG_FOLDER_KEYS = { __proto__: null, firmware: 'lastFirmwareFolder' };
const FOLDER_MEMORY_KEYS = ['lastDialogFolder', ...new Set(Object.values(DIALOG_FOLDER_KEYS))];

// In-memory zoom level — single source of truth; avoids disk reads on resize
// and eliminates races between the resize and devtools-opened/closed handlers.
let _currentZoom = DEFAULT_ZOOM_LEVEL;

// Ensure config directory exists
function ensureConfigDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

// Clamp zoom level to valid range [MIN_ZOOM_LEVEL, MAX_ZOOM_LEVEL]
function clampZoom(level) {
  const n = Number(level);
  return Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, Number.isNaN(n) ? DEFAULT_ZOOM_LEVEL : n));
}

// Load unified app config (zoom level, last dialog folder, window bounds, etc.)
function loadConfig() {
  try {
    if (fs.existsSync(APP_CONFIG_FILE)) {
      const data = fs.readFileSync(APP_CONFIG_FILE, 'utf8');
      const config = JSON.parse(data);
      const wb = config.windowBounds;
      const folders = {};
      for (const key of FOLDER_MEMORY_KEYS) {
        folders[key] = typeof config[key] === 'string' ? config[key] : '';
      }
      return {
        zoomLevel: typeof config.zoomLevel === 'number' ? config.zoomLevel : DEFAULT_ZOOM_LEVEL,
        ...folders,
        windowBounds: (wb && typeof wb.x === 'number' && typeof wb.y === 'number' &&
                       typeof wb.width === 'number' && typeof wb.height === 'number') ? wb : null,
        isMaximized: typeof config.isMaximized === 'boolean' ? config.isMaximized : false,
      };
    }
  } catch (e) {
    console.error('Failed to load app config:', e);
  }
  return {
    zoomLevel: DEFAULT_ZOOM_LEVEL,
    ...Object.fromEntries(FOLDER_MEMORY_KEYS.map(key => [key, ''])),
    windowBounds: null,
    isMaximized: false,
  };
}

// Save unified app config (sanitizes known fields, merges with existing config)
function saveConfig(patch) {
  try {
    ensureConfigDir();
    const sanitizedPatch = {};
    if ('zoomLevel' in patch) {
      sanitizedPatch.zoomLevel = clampZoom(patch.zoomLevel);
    }
    for (const key of FOLDER_MEMORY_KEYS) {
      if (key in patch) {
        sanitizedPatch[key] = typeof patch[key] === 'string' ? patch[key] : '';
      }
    }
    if ('windowBounds' in patch) {
      const b = patch.windowBounds;
      if (b && typeof b.x === 'number' && typeof b.y === 'number' &&
          typeof b.width === 'number' && typeof b.height === 'number' &&
          b.width >= MIN_WINDOW_WIDTH && b.height >= MIN_WINDOW_HEIGHT) {
        sanitizedPatch.windowBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    if ('isMaximized' in patch) {
      sanitizedPatch.isMaximized = Boolean(patch.isMaximized);
    }
    const existing = loadConfig();
    fs.writeFileSync(APP_CONFIG_FILE, JSON.stringify({ ...existing, ...sanitizedPatch }, null, 2));
  } catch (e) {
    console.error('Failed to save app config:', e);
  }
}

// Apply and persist a zoom change: clamps, updates in-memory state, sets webContents level, saves to disk.
// All zoom mutations must go through this function to keep _currentZoom consistent.
function applyZoom(win, level) {
  if (!win || win.isDestroyed() || !win.webContents) { return; }
  const previous = _currentZoom;
  const clamped = clampZoom(level);
  _currentZoom = clamped;
  win.webContents.setZoomLevel(clamped);
  if (clamped !== previous) {
    saveConfig({ zoomLevel: clamped });
  }
}

function getInitialWindowBounds() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const workArea = display.workArea;
  const width = Math.min(PREFERRED_WINDOW_WIDTH, workArea.width);
  const height = Math.min(PREFERRED_WINDOW_HEIGHT, workArea.height);

  return {
    width,
    height,
    x: workArea.x + Math.max(0, Math.floor((workArea.width - width) / 2)),
    y: workArea.y + Math.max(0, Math.floor((workArea.height - height) / 2)),
  };
}

// Returns true if the given bounds have sufficient overlap with at least one display
// to ensure the window is visible and grabbable after a monitor configuration change.
function isValidWindowBounds(bounds) {
  if (!bounds || typeof bounds.x !== 'number' || typeof bounds.y !== 'number' ||
      typeof bounds.width !== 'number' || typeof bounds.height !== 'number') {
    return false;
  }
  if (bounds.width < MIN_WINDOW_WIDTH || bounds.height < MIN_WINDOW_HEIGHT) {
    return false;
  }
  return screen.getAllDisplays().some(display => {
    const wa = display.workArea;
    // Enough of the title bar must be within the workArea to be grabbable
    const titleBarVisible =
      bounds.y >= wa.y &&
      bounds.y + MIN_TITLE_BAR_GRAB_HEIGHT <= wa.y + wa.height;
    // Window must have meaningful horizontal overlap (not just a sliver)
    const horizontalOverlap =
      Math.min(bounds.x + bounds.width, wa.x + wa.width) - Math.max(bounds.x, wa.x) > MIN_VISIBLE_HORIZONTAL_OVERLAP;
    return titleBarVisible && horizontalOverlap;
  });
}

// Returns startup bounds: saved position/size if valid, otherwise full work area (first launch).
function getStartupWindowBounds(config) {
  if (config.windowBounds && isValidWindowBounds(config.windowBounds)) {
    return config.windowBounds;
  }
  // First launch or invalid saved bounds: fill the available work area
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const workArea = display.workArea;
  return { x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height };
}

function resetWindowToPreferredBounds(win) {
  if (!win || win.isDestroyed()) {
    return;
  }

  if (win.isMinimized()) {
    win.restore();
  }

  if (win.isFullScreen()) {
    win.setFullScreen(false);
  }

  if (win.isMaximized()) {
    win.unmaximize();
  }

  win.setBounds(getInitialWindowBounds());
}

// --- Serial port IPC bridge ---
let _serialPort = null; // active serialport instance
// Bumped by every serial-connect/serial-disconnect call. A connect in flight across an
// `await` re-checks its captured generation before touching `_serialPort` or attaching
// listeners, so a concurrent disconnect/reconnect (e.g. a flash's reboot-and-reenumerate
// handshake) can't race it into using a stale/nulled port instance.
let _serialGen = 0;

// IPC: list serial ports from main process
ipcMain.handle('serial-list-ports', async () => {
  try {
    const { SerialPort } = require('serialport');
    const ports = await SerialPort.list();
    return ports
      .filter(p => !/^\/dev\/ttyS\d+$/.test(p.path || ''))  // exclude bare hardware UARTs
      .map(p => ({
        path: p.path,
        vendorId: p.vendorId,
        productId: p.productId,
        manufacturer: p.manufacturer
      }));
  } catch (e) {
    console.error('main.js: serialport list failed, trying fs fallback:', e.message);
    try {
      const entries = fs.readdirSync('/dev').filter(f => /^tty(USB|ACM)\d+$/.test(f));
      return entries.map(f => ({ path: '/dev/' + f }));
    } catch (fsErr) {
      return [];
    }
  }
});

// IPC: open serial port
ipcMain.handle('serial-connect', async (event, portPath, options) => {
  const myGen = ++_serialGen;
  let port;
  try {
    const { SerialPort } = require('serialport');
    if (_serialPort && _serialPort.isOpen) {
      await new Promise((resolve) => _serialPort.close((err) => {
        if (err) { console.warn('main.js: error closing previous port:', err.message); }
        resolve();
      }));
    }
    if (myGen !== _serialGen) { return null; } // superseded while closing the previous port

    port = new SerialPort({
      path: portPath,
      baudRate: options.bitrate || 115200,
      autoOpen: false,
    });
    await new Promise((resolve, reject) => {
      port.open((err) => err ? reject(err) : resolve());
    });
    if (myGen !== _serialGen) {
      // A later serial-connect/serial-disconnect superseded this call while open() was pending.
      try { port.close(() => {}); } catch (closeErr) { console.warn('main.js: error closing superseded port:', closeErr.message); }
      return null;
    }

    _serialPort = port;
    // Forward incoming data to renderer
    port.on('data', (data) => {
      if (myGen !== _serialGen) { return; } // listener from a superseded connect
      safeSendToRenderer(event.sender, 'serial-data', data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    });
    // Enhanced error handler to prevent uncaught exceptions
    port.on('error', (err) => {
      if (myGen !== _serialGen) { return; }
      console.error('main.js serialport error:', err.message);
      safeSendToRenderer(event.sender, 'serial-error', err.message);
      // Attempt graceful recovery
      if (_serialPort === port && port.isOpen) {
        port.close((err) => {
          if (err) { console.error('main.js: error closing serial port after error:', err.message); }
          else { console.log('main.js: closed serial port after error'); }
        });
      }
    });
    port.on('close', () => {
      if (myGen !== _serialGen) { return; }
      safeSendToRenderer(event.sender, 'serial-close');
    });
    return { connectionId: 1, bitrate: options.bitrate || 115200 };
  } catch (e) {
    console.error('main.js: serial-connect failed:', e.message);
    if (port && port.isOpen) {
      try { port.close(() => {}); } catch (closeErr) { console.warn('main.js: error closing port after connect failure:', closeErr.message); }
    }
    return null;
  }
});

// IPC: send data over serial port
ipcMain.handle('serial-send', async (event, bufferData) => {
  const port = _serialPort; // capture: a concurrent disconnect/reconnect must not redirect this write
  if (!port || !port.isOpen) { return { bytesSent: 0, error: 'not_connected' }; }
  const buf = Buffer.from(bufferData);
  return new Promise((resolve) => {
    let settled = false;
    // Timeout protection: prevent indefinite hang on native module
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        console.error('main.js: serial-send timeout after 10s, forcibly resolving');
        resolve({ bytesSent: 0, error: 'timeout' });
      }
    }, 10000);

    try {
      port.write(buf, (err) => {
        if (settled) { return; }
        if (err) {
          settled = true;
          clearTimeout(timeoutId);
          console.error('main.js: serial-send write error:', err.message);
          resolve({ bytesSent: 0, error: err.message });
        } else {
          // Resolve immediately after write() callback — matches Chrome serial API behavior.
          // The OS kernel buffers and orders TX; drain() serializes writes and degrades MSP throughput.
          settled = true;
          clearTimeout(timeoutId);
          resolve({ bytesSent: buf.length });
        }
      });
    } catch (e) {
      if (settled) { return; }
      settled = true;
      clearTimeout(timeoutId);
      console.error('main.js: serial-send exception:', e.message);
      resolve({ bytesSent: 0, error: e.message });
    }
  });
});

// IPC: close serial port
ipcMain.handle('serial-disconnect', async () => {
  ++_serialGen; // invalidate any serial-connect currently in flight
  const port = _serialPort;
  _serialPort = null;
  if (!port || !port.isOpen) {
    return true;
  }
  return new Promise((resolve) => {
    const timeoutId = setTimeout(() => {
      console.error('main.js: serial-disconnect timeout, forcing cleanup');
      resolve(false);
    }, 5000);

    try {
      port.close((err) => {
        clearTimeout(timeoutId);
        resolve(!err);
      });
    } catch (e) {
      clearTimeout(timeoutId);
      console.error('main.js: serial-disconnect exception:', e.message);
      resolve(false);
    }
  });
});

// IPC: detect DFU USB devices
// IPC: TCP socket (for SITL / MSP-over-TCP connections)
const net = require('net');
const _tcpSockets = new Map();
let _tcpSocketCounter = 0;

ipcMain.handle('tcp-connect', async (event, socketId, host, port) => {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    _tcpSockets.set(socketId, socket);
    socket.setNoDelay(true);

    // Connection timeout: 10 seconds
    const timeoutMs = 10000;
    let timeoutId = null;
    let resolved = false;

    socket.on('data', (data) => {
      safeSendToRenderer(event.sender, 'tcp-data', socketId, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    });
    socket.on('error', (err) => {
      console.error(`main.js: tcp socket ${socketId} error:`, err.message);
      safeSendToRenderer(event.sender, 'tcp-error', socketId, err.message);
    });
    socket.on('close', () => {
      _tcpSockets.delete(socketId);
      safeSendToRenderer(event.sender, 'tcp-close', socketId);
    });

    const connectionErrorHandler = () => {
      if (!resolved) {
        resolved = true;
        if (timeoutId) { clearTimeout(timeoutId); }
        resolve(-102); // CONNECTION_REFUSED
      }
    };

    const handleConnectionTimeout = () => {
      if (!resolved) {
        resolved = true;
        socket.removeListener('error', connectionErrorHandler);
        socket.destroy();
        _tcpSockets.delete(socketId);
        console.error(`main.js: tcp socket ${socketId} connection timeout (${host}:${port})`);
        resolve(-103); // CONNECTION_TIMEOUT
      }
    };

    socket.once('error', connectionErrorHandler);
    timeoutId = setTimeout(handleConnectionTimeout, timeoutMs);

    socket.connect(port, host, () => {
      if (!resolved) {
        resolved = true;
        if (timeoutId) { clearTimeout(timeoutId); }
        socket.removeListener('error', connectionErrorHandler);
        resolve(0);
      }
    });
  });
});

ipcMain.handle('tcp-send', async (event, socketId, data) => {
  const socket = _tcpSockets.get(socketId);
  if (!socket || socket.destroyed) { return { resultCode: -100 }; }
  return new Promise((resolve) => {
    socket.write(Buffer.from(data), (err) => {
      resolve(err ? { resultCode: -1 } : { resultCode: 0, bytesSent: data.length });
    });
  });
});

ipcMain.handle('tcp-disconnect', async (event, socketId) => {
  const socket = _tcpSockets.get(socketId);
  if (socket) { socket.destroy(); _tcpSockets.delete(socketId); }
  return true;
});

ipcMain.handle('tcp-allocate', async () => {
  return ++_tcpSocketCounter;
});
const _usbOpenDevices = new Map();

function usbKeyFromDevice(device) {
  return device.handle;
}

async function findUsbDeviceByKey(key) {
  const { usb } = require('usb');
  const devices = await usb.getDevices();
  return devices.find((d) => usbKeyFromDevice(d) === key) || null;
}

async function ensureUsbDeviceOpen(key) {
  let device = _usbOpenDevices.get(key);
  if (!device) {
    device = await findUsbDeviceByKey(key);
  }
  if (!device) {
    throw new Error(`USB device not found: ${key}`);
  }
  if (!device.opened) {
    await device.open();
  }
  _usbOpenDevices.set(key, device);
  return device;
}

// usb@3.x defaults every native transfer to a 1000ms timeout unless an
// explicit timeout is passed — far too short for a large-sector flash erase,
// which can leave the device silent past that window while genuinely busy.
const USB_NATIVE_TRANSFER_TIMEOUT_MS = 10000;

function usbTransferBuffer(result) {
  if (!result.data) {
    return Buffer.alloc(0);
  }
  return Buffer.from(result.data.buffer, result.data.byteOffset, result.data.byteLength);
}

// String descriptors (serial, manufacturer, product) come from usb@3.x getters
// that read them from the OS cache or open the device briefly. A getter throws
// when the OS denies access (for example a missing udev rule on Linux) or the
// device never answers the string request; a missing descriptor reads as null.
// DFU bootloaders often lack a serial string. Every failure maps to ''. The
// result is cached per device key so the renderer's polling does not reopen
// the device on every call. The key is the OS handle; the OS can reuse it for
// a different device, so a cache entry lives only while the device stays in
// the list. The renderer polls this list (port_handler.js TIMEOUT_CHECK, 500 ms),
// which drops an entry within one poll of an unplug.
const _usbDescriptorCache = new Map();

function usbReadString(device, property) {
  try {
    const value = device[property];
    return typeof value === 'string' ? value : '';
  } catch (e) {
    return '';
  }
}

function usbDescriptorStrings(device) {
  const key = usbKeyFromDevice(device);
  let strings = _usbDescriptorCache.get(key);
  if (!strings) {
    strings = {
      serialNumber: usbReadString(device, 'serialNumber'),
      manufacturer: usbReadString(device, 'manufacturerName'),
      product: usbReadString(device, 'productName'),
    };
    _usbDescriptorCache.set(key, strings);
  }
  return strings;
}

ipcMain.handle('usb-list-dfu', async (event, filters) => {
  try {
    const { usb } = require('usb');
    // The renderer owns the ID list (port_handler.js usbDevices); no second table here.
    const DFU_IDS = Array.isArray(filters) ? filters : [];

    const devices = await usb.getDevices();
    const matches = devices
      .filter((d) => DFU_IDS.some((id) => id.vendorId === d.vendorId && id.productId === d.productId));
    // Drop cache entries of devices that are gone.
    const present = new Set(matches.map(usbKeyFromDevice));
    for (const key of _usbDescriptorCache.keys()) {
      if (!present.has(key)) {
        _usbDescriptorCache.delete(key);
      }
    }
    return matches.map((d) => ({
      device: usbKeyFromDevice(d),
      vendorId: d.vendorId,
      productId: d.productId,
      ...usbDescriptorStrings(d),
    }));
  } catch (e) {
    console.error('usb-list-dfu error:', e.message);
    return [];
  }
});

ipcMain.handle('usb-open-device', async (event, deviceKey) => {
  try {
    await ensureUsbDeviceOpen(deviceKey);
    return { success: true };
  } catch (e) {
    console.error('usb-open-device error:', e.message);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('usb-close-device', async (event, deviceKey) => {
  try {
    const device = _usbOpenDevices.get(deviceKey);
    if (device && device.opened) {
      await device.close();
    }
    _usbOpenDevices.delete(deviceKey);
    return { success: true };
  } catch (e) {
    console.error('usb-close-device error:', e.message);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('usb-claim-interface', async (event, deviceKey, interfaceNumber) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    await device.claimInterface(interfaceNumber);
    return { success: true };
  } catch (e) {
    console.error('usb-claim-interface error:', e.message);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('usb-release-interface', async (event, deviceKey, interfaceNumber) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    await device.releaseInterface(interfaceNumber);
    return { success: true };
  } catch (e) {
    console.error('usb-release-interface error:', e.message);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('usb-get-configuration', async (event, deviceKey) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    const configuration = device.configuration || {};
    // Flatten ALL interface alternate settings — mirrors Chrome USB API config.interfaces
    // e.g. STM32 DFU has interface 0 with 4 alt settings (Internal Flash, Option Bytes, OTP, Device Info)
    const interfaces = [];
    (configuration.interfaces || []).forEach((iface) => {
      (iface.alternates || []).forEach((alt) => {
        interfaces.push({
          interfaceNumber: iface.interfaceNumber,
          alternateSetting: alt.alternateSetting,
          endpoints: (alt.endpoints || []).map((ep) => ({
            address: ep.endpointNumber | (ep.direction === 'in' ? 0x80 : 0),
          })),
        });
      });
    });

    console.log('usb-get-configuration: found', interfaces.length, 'interface alt settings');
    return {
      resultCode: 0,
      configurationValue: configuration.configurationValue || 1,
      interfaces,
    };
  } catch (e) {
    console.error('usb-get-configuration error:', e.message);
    return { resultCode: 1, interfaces: [] };
  }
});

ipcMain.handle('usb-control-transfer', async (event, deviceKey, options) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    const setup = {
      requestType: options.requestType || 'standard',
      recipient: options.recipient || 'device',
      request: options.request,
      value: options.value || 0,
      index: options.index || 0,
    };

    if (options.direction === 'in') {
      const length = options.length || 0;
      const result = await withTimeout(
        device.controlTransferIn(setup, length, USB_NATIVE_TRANSFER_TIMEOUT_MS),
        12000, 'USB control transfer timeout',
      );
      if (result.status === 'stall') {
        console.warn('usb-control-transfer: device stalled (expected during DFU error recovery)');
        return { resultCode: 1, bytesTransferred: 0, data: [] };
      }
      if (result.status !== 'ok') {
        throw new Error(`USB control transfer failed: ${result.status}`);
      }
      const data = usbTransferBuffer(result);
      return { resultCode: 0, bytesTransferred: data.length, data: Array.from(data) };
    }

    const outData = options.data ? Buffer.from(options.data) : Buffer.alloc(0);
    const result = await withTimeout(
      device.controlTransferOut(setup, outData, USB_NATIVE_TRANSFER_TIMEOUT_MS),
      12000, 'USB control transfer timeout',
    );
    if (result.status === 'stall') {
      console.warn('usb-control-transfer: device stalled (expected during DFU error recovery)');
      return { resultCode: 1, bytesTransferred: 0, data: [] };
    }
    if (result.status !== 'ok') {
      throw new Error(`USB control transfer failed: ${result.status}`);
    }
    return { resultCode: 0, bytesTransferred: result.bytesWritten };
  } catch (e) {
    if (e.message && e.message.toLowerCase().includes('stall')) {
      // STALL is a valid DFU device response (device in dfuERROR, protocol
      // clears it via DFU_CLRSTATUS). usb@3.x rejects on stall rather than
      // resolving {status: 'stall'} as its own type contract documents.
      console.warn('usb-control-transfer: device stalled (expected during DFU error recovery)');
    } else {
      console.error('usb-control-transfer error:', e.message);
    }
    return { resultCode: 1, bytesTransferred: 0, data: [] };
  }
});

ipcMain.handle('usb-bulk-transfer', async (event, deviceKey, options) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    const endpointNumber = options.endpoint || 1;
    const direction = options.direction === 'in' ? 'in' : 'out';

    const clearHaltOnTimeout = () => {
      device.clearHalt(direction, endpointNumber).catch(() => {
        // best-effort recovery only — original error already propagates
      });
    };

    if (direction === 'in') {
      const length = options.length || 64;
      const result = await withTimeout(
        device.transferIn(endpointNumber, length, USB_NATIVE_TRANSFER_TIMEOUT_MS),
        12000, 'USB bulk IN transfer timeout',
      ).catch((err) => { clearHaltOnTimeout(); throw err; });
      if (result.status !== 'ok') {
        throw new Error(`USB bulk transfer failed: ${result.status}`);
      }
      const data = usbTransferBuffer(result);
      return { resultCode: 0, bytesTransferred: data.length, data: Array.from(data) };
    }

    const outData = options.data ? Buffer.from(options.data) : Buffer.alloc(0);
    const result = await withTimeout(
      device.transferOut(endpointNumber, outData, USB_NATIVE_TRANSFER_TIMEOUT_MS),
      12000, 'USB bulk OUT transfer timeout',
    ).catch((err) => { clearHaltOnTimeout(); throw err; });
    if (result.status !== 'ok') {
      throw new Error(`USB bulk transfer failed: ${result.status}`);
    }
    return { resultCode: 0, bytesTransferred: result.bytesWritten };
  } catch (e) {
    console.error('usb-bulk-transfer error:', e.message);
    return { resultCode: 1, bytesTransferred: 0, data: [] };
  }
});

ipcMain.handle('usb-reset-device', async (event, deviceKey) => {
  try {
    const device = await ensureUsbDeviceOpen(deviceKey);
    await device.reset();
    return { success: true, resultCode: 0 };
  } catch (e) {
    console.error('usb-reset-device error:', e.message);
    return { success: false, resultCode: 1 };
  }
});

// --- File system dialog IPC bridge ---
const { dialog } = require('electron');

// Native dialogs opened without a parent window are non-modal, so a second
// IPC call before the first resolves (double-click, double-triggered handler)
// spawns a second OS dialog instead of focusing the existing one.
let dialogChooseEntryInProgress = false;

// IPC: show open/save file dialog; persists last-used folder across sessions
ipcMain.handle('dialog:choose-entry', async (event, options) => {
  if (dialogChooseEntryInProgress) {
    return { canceled: true };
  }
  dialogChooseEntryInProgress = true;
  try {
    const { type, suggestedName, accepts, dialogId } = options;
    const folderKey = DIALOG_FOLDER_KEYS[dialogId] || 'lastDialogFolder';
    const config = loadConfig();
    // Fall back to the shared folder until this bucket has its own stored value.
    const lastFolder = config[folderKey] || config.lastDialogFolder;

    if (type === 'saveFile') {
      const filters = accepts ? accepts.map(a => ({ name: a.description, extensions: a.extensions })) : [];
      // Prefer last-used folder; fall back to suggestedName (which may itself be a filename only)
      const defaultPath = lastFolder
        ? path.join(lastFolder, suggestedName || '')
        : suggestedName;
      const result = await dialog.showSaveDialog({
        defaultPath,
        filters: filters.length > 0 ? filters : undefined,
      });
      if (!result.canceled && result.filePath) {
        saveConfig({ [folderKey]: path.dirname(result.filePath) });
      }
      return result;
    } else if (type === 'openFile') {
      const openFilters = accepts
        ? accepts.filter(a => Array.isArray(a.extensions) && a.extensions.length > 0)
                 .map(a => ({ name: a.description, extensions: a.extensions }))
        : [];
      // Use last-used folder as defaultPath; suggestedName is rarely set for openFile
      const defaultPath = lastFolder || suggestedName;
      const result = await dialog.showOpenDialog({
        defaultPath,
        filters: openFilters,
        properties: ['openFile'],
      });
      if (!result.canceled && result.filePaths && result.filePaths[0]) {
        saveConfig({ [folderKey]: path.dirname(result.filePaths[0]) });
      }
      return result;
    }
    return { canceled: true };
  } finally {
    dialogChooseEntryInProgress = false;
  }
});

// IPC: write binary content to file (preserves binary data)
// position: byte offset to write at; null means append (legacy) or create (isFirstWrite)
ipcMain.handle('dialog:write-binary-file', async (event, filePath, byteArray, isFirstWrite = true, position = null) => {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const buffer = Buffer.from(byteArray);
  if (isFirstWrite) {
    // Create/truncate and write from the beginning
    await fs.promises.writeFile(filePath, buffer, { flag: 'w' });
  } else if (position !== null && Number.isFinite(position)) {
    // Write at the specified position without truncating (seek-based write)
    const fh = await fs.promises.open(filePath, 'r+');
    try {
      await fh.write(buffer, 0, buffer.length, position);
    } finally {
      await fh.close();
    }
  } else {
    // Append chunk to existing file (legacy behaviour)
    await fs.promises.writeFile(filePath, buffer, { flag: 'a' });
  }
  // Log only on first write (start); suppress per-chunk logs
  if (isFirstWrite) {
    console.log(`[FILE] Writing to: ${filePath}`);
  }
  return buffer.length;
});

// IPC: read file as UTF-8 text (used by fileEntry.file() in preload chromeFileSystem shim)
ipcMain.handle('dialog:read-file', async (event, filePath) => {
  const data = await fs.promises.readFile(filePath);
  return data;
});

// IPC: truncate file to size
ipcMain.handle('dialog:get-file-size', async (_event, filePath) => {
    try {
        const stat = await fs.promises.stat(filePath);
        return stat.size;
    } catch (e) {
        return 0; // file doesn't exist yet
    }
});

ipcMain.handle('dialog:truncate-file', async (event, filePath, size) => {
  try {
    // Ensure the directory exists before truncating
    const dir = path.dirname(filePath);
    await fs.promises.mkdir(dir, { recursive: true });
    // Create file if it doesn't exist, then truncate
    try {
      await fs.promises.truncate(filePath, size);
    } catch (err) {
      if (err.code === 'ENOENT') {
        // File doesn't exist, create it as empty
        await fs.promises.writeFile(filePath, Buffer.alloc(size));
      } else {
        throw err;
      }
    }
    return size;
  } catch (e) {
    console.error(`Truncate failed for ${filePath}:`, e.message);
    throw e;
  }
});

ipcMain.handle('zoom-step', (_event, delta) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    applyZoom(mainWindow, _currentZoom + (delta > 0 ? 1 : -1));
  }
});

const RECEIVER_MSP_URL = pathToFileURL(path.join(__dirname, 'dist', 'tabs', 'receiver_msp.html')).href;

function createWindow() {
  const buildMode = getBuildMode();
  setupMenu(buildMode);
  const startupConfig = loadConfig();
  const initialBounds = getStartupWindowBounds(startupConfig);

  const windowIconPath = getWindowIconPath();

  const win = new BrowserWindow({
    width: initialBounds.width,
    height: initialBounds.height,
    x: initialBounds.x,
    y: initialBounds.y,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      preload: path.join(__dirname, 'dist', 'support', 'preload.js'),
      backgroundThrottling: false, // keep flash/erase timers running at full rate when window is unfocused
    },
    icon: windowIconPath,
  });

  // Restore maximized state from last session
  if (startupConfig.isMaximized) {
    win.maximize();
  }

  // Enforce minimum window size multiple ways for cross-platform compatibility
  win.setMinimumSize(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT);

  // Active enforcement: if window size falls below minimum after any resize, restore it
  let _resizeZoomTimer = null;
  let _devtoolsZoomTimer = null; // shared between devtools-opened/closed to prevent timer leaks
  const debouncedZoomReapply = () => {
    if (_resizeZoomTimer) { clearTimeout(_resizeZoomTimer); }
    _resizeZoomTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || !win.webContents) {
        _resizeZoomTimer = null;
        return;
      }
      if (win.webContents.getZoomLevel() !== _currentZoom) {
        win.webContents.setZoomLevel(_currentZoom);
      }
      _resizeZoomTimer = null;
    }, 150);
  };
  
  win.on('resize', () => {
    const [width, height] = win.getSize();
    if (width < MIN_WINDOW_WIDTH || height < MIN_WINDOW_HEIGHT) {
      win.setSize(Math.max(width, MIN_WINDOW_WIDTH), Math.max(height, MIN_WINDOW_HEIGHT));
    }
    // Re-apply current zoom: Chromium can silently reset zoom level when window resizes
    debouncedZoomReapply();
  });

  // Also prevent moves that would resize
  win.on('moved', () => {
    const [width, height] = win.getSize();
    if (width < MIN_WINDOW_WIDTH || height < MIN_WINDOW_HEIGHT) {
      win.setSize(Math.max(width, MIN_WINDOW_WIDTH), Math.max(height, MIN_WINDOW_HEIGHT));
    }
  });

  win.loadFile(path.join(__dirname, 'dist', 'main.html'));

  // Reapply after window is fully loaded (some platforms need this)
  win.webContents.on('did-finish-load', () => {
    win.setMinimumSize(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT);
    const [width, height] = win.getSize();
    if (width < MIN_WINDOW_WIDTH || height < MIN_WINDOW_HEIGHT) {
      win.setSize(Math.max(width, MIN_WINDOW_WIDTH), Math.max(height, MIN_WINDOW_HEIGHT));
    }
    
    // Load saved zoom level or use default (Ctrl+0 actual size)
    applyZoom(win, loadConfig().zoomLevel);
  });
  
  // Save zoom level when it changes (e.g., mouse-wheel / pinch zoom)
  win.webContents.on('zoom-changed', (_event, _direction) => {
    applyZoom(win, win.webContents.getZoomLevel());
  });

  // Intercept new window requests (e.g., target="_blank" links) and open in system browser
  win.webContents.setWindowOpenHandler(({ url, features }) => {
    // Open external links in the system default browser
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
      return { action: 'deny' }; // Prevent Electron from opening its own window
    }
    if (url === RECEIVER_MSP_URL) {
      // receiver.js computes this from the connected FC's actual channel count
      // (more AUX channels needs a taller popup); fall back to a sane default.
      const requestedHeightMatch = /(?:^|,)height=(\d+)/.exec(features || '');
      const height = requestedHeightMatch ? Math.max(500, parseInt(requestedHeightMatch[1], 10)) : 700;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 370,
          height,
          minWidth: 370,
          maxWidth: 370,
          minHeight: 500, // user can still resize taller if this guess runs short
          resizable: true,
          alwaysOnTop: true,
          autoHideMenuBar: true, // no menu bar, but keep Ctrl+R/etc. accelerators live (see setMenu(null) history)
        },
      };
    }
    // Deny all other URLs (file://, app://, etc.) to avoid Electron's "response must be an object" console error
    return { action: 'deny' };
  });

  // Save window bounds and maximized state on close.
  // 'close' fires before the window is destroyed, so getNormalBounds() is always safe here.
  // getNormalBounds() returns the pre-maximize size so restoring normal bounds
  // works correctly even when closing while maximized.
  win.on('close', () => {
    saveConfig({ isMaximized: win.isMaximized(), windowBounds: win.getNormalBounds() });
  });

  // Clear all timers and release window reference on close
  win.on('closed', () => {
    if (_resizeZoomTimer) {
      clearTimeout(_resizeZoomTimer);
      _resizeZoomTimer = null;
    }
    if (_devtoolsZoomTimer) {
      clearTimeout(_devtoolsZoomTimer);
      _devtoolsZoomTimer = null;
    }
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  // Re-apply current zoom when DevTools opens/closes (Electron/Chromium can reset zoom on DevTools operations)
  // Both events share _devtoolsZoomTimer so rapid open/close doesn't leak multiple timers.
  win.webContents.on('devtools-opened', () => {
    if (_devtoolsZoomTimer) { clearTimeout(_devtoolsZoomTimer); }
    _devtoolsZoomTimer = setTimeout(() => {
      applyZoom(win, _currentZoom);
    }, 150);
  });

  win.webContents.on('devtools-closed', () => {
    if (_devtoolsZoomTimer) { clearTimeout(_devtoolsZoomTimer); }
    _devtoolsZoomTimer = setTimeout(() => {
      applyZoom(win, _currentZoom);
    }, 150);
  });

  // Handle zoom keyboard shortcuts via before-input-event so numpad keys and Shift+Equal
  // (Ctrl++ on US keyboards) work reliably. event.preventDefault() suppresses the menu
  // accelerator so only this handler fires for keyboard-triggered zoom changes.
  // Note: setZoomLevel() does NOT emit 'zoom-changed'; applyZoom() handles _currentZoom
  // update and saveConfig() directly so persistence and resize-recovery work correctly.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) { return; }
    const code = input.code;
    if (code === 'Equal' || code === 'NumpadAdd') {
      // Accepts Ctrl+= and Ctrl++ (Shift+Equal) for zoom in
      event.preventDefault();
      applyZoom(win, _currentZoom + 1);
    } else if (code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault();
      applyZoom(win, _currentZoom - 1);
    } else if (code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault();
      applyZoom(win, DEFAULT_ZOOM_LEVEL);
    }
  });

  // Setup context menu for right-click (cut/copy/paste/select all)
  win.webContents.on('context-menu', (_event, _params) => {
    const contextMenu = Menu.buildFromTemplate([
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ]);
    contextMenu.popup(win);
  });

  // Intercept navigation to external URLs and open them in system browser
  win.webContents.on('will-navigate', (event, url) => {
    const appPath = 'file://' + path.join(__dirname, 'dist');
    if (!url.startsWith(appPath) && (url.startsWith('http://') || url.startsWith('https://'))) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Capture renderer console output and kill app on error
  // Electron 41+ uses string levels: 'verbose', 'info', 'warning', 'error'
  // Default (dev): show warnings+errors only. Set VERBOSE=1 to show all.
  // Uses Event<WebContentsConsoleMessageEventParams> object
  win.webContents.on('console-message', (event) => {
    const { level, message, lineNumber, sourceId } = event;
    if (message) {
      // Map string level to numeric priority for comparison
      const levelMap = { 'verbose': 0, 'info': 1, 'warning': 2, 'error': 3 };
      const numericLevel = levelMap[level] !== undefined ? levelMap[level] : (typeof level === 'number' ? level : 1);

      const verbose = process.env.VERBOSE === '1';
      if (verbose || numericLevel >= 2) {
        const tag = numericLevel >= 3 ? '[Renderer ERROR]' : numericLevel >= 2 ? '[Renderer WARN]' : '[Renderer]';
        console.log(`${tag} ${message} (${sourceId || ''}:${lineNumber || ''})`);
      }
      const trimmedMessage = message.trim();
      const undefinedRefPattern = /^[A-Za-z_$][\w$]* is not defined$/;
      const isAppSource = typeof sourceId === 'string' && (
        sourceId.includes('/dist/') ||
        sourceId.includes('/src/') ||
        sourceId.endsWith('main.html')
      );
      if (numericLevel >= 3 && undefinedRefPattern.test(trimmedMessage) && isAppSource) {
        console.error(`Renderer ReferenceError detected: ${trimmedMessage} (${sourceId || ''}:${lineNumber || ''})`);
      }
    }
  });
  win.webContents.on('crashed', () => {
    console.error('Renderer process crashed!');
  });

  mainWindow = win;
}

// Attempt to acquire single-instance lock with retry logic for dev mode.
// In development (yarn dev), Electron Forge's watch process can cause race conditions
// where the old process hasn't released its lock file before the new one starts.
// We retry a few times to handle this gracefully while maintaining lock enforcement.
const isDev = process.env.NODE_ENV === 'development';

function tryAcquireSingleInstanceLock() {
  const lockAcquired = app.requestSingleInstanceLock();

  if (lockAcquired) {
    app.on('second-instance', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.focus();
      }
    });

    app.whenReady().then(createWindow);
    return true;
  }

  // Lock acquisition failed — another instance is running
  console.log('[EmuConfigurator] Another instance is already running. Exiting.');
  app.quit();
  return false;
}

const hasSingleInstanceLock = tryAcquireSingleInstanceLock();

// Best-effort cleanup of hardware connections before the process exits.
// The OS will reclaim handles anyway, but explicit cleanup avoids libusb/serialport
// "device still open" warnings and ensures the device is left in a clean state.
let _allowProcessQuit = false;

function withTimeout(promise, timeoutMs, timeoutMessage) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

async function cleanupConnectionsBeforeQuit() {
  const usbCleanupPromises = [];

  for (const [, device] of _usbOpenDevices) {
    const cleanupOneDevice = withTimeout((async () => {
      try {
        // DFU_CLRSTATUS (USB class request): bmRequestType=0x21, bRequest=0x04,
        // wValue=0, wIndex=0, wLength=0 — clears DFU status bits and returns
        // the device to dfuIDLE so it can be safely closed.
        await device.controlTransferOut({
          requestType: 'class', recipient: 'interface', request: 0x04, value: 0, index: 0,
        });
      } catch {
        // device may already be detached or in a state that rejects this — still attempt close
      }
      try {
        await device.close();
      } catch {
        // ignore close errors
      }
    })(), 2000, 'USB cleanup timeout').catch((error) => {
      console.error('USB cleanup error:', error.message);
    });

    usbCleanupPromises.push(cleanupOneDevice);
  }

  await Promise.allSettled(usbCleanupPromises);
  _usbOpenDevices.clear();

  ++_serialGen; // invalidate any serial-connect still in flight during shutdown, even if _serialPort isn't assigned yet
  if (_serialPort && _serialPort.isOpen) {
    try {
      const currentPort = _serialPort;
      await withTimeout(new Promise((resolve) => {
        const closePort = () => {
          try {
            currentPort.close(() => resolve());
          } catch {
            resolve();
          }
        };

        currentPort.write(Buffer.from('exit\r'), () => {
          setTimeout(closePort, 100);
        });
      }), 3000, 'Serial cleanup timeout');
    } catch (error) {
      console.error('Serial cleanup error:', error.message);
      try {
        _serialPort.close(() => {});
      } catch {
        // ignore forced close errors
      }
    } finally {
      _serialPort = null;
    }
  }
}

app.on('will-quit', (event) => {
  if (_allowProcessQuit) {
    return;
  }

  event.preventDefault();
  cleanupConnectionsBeforeQuit()
    .catch((error) => {
      console.error('Quit cleanup failed:', error.message);
    })
    .finally(() => {
      _allowProcessQuit = true;
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && hasSingleInstanceLock) {
    createWindow();
  }
});
