const path = require("path");
const { app, BrowserWindow, ipcMain } = require("electron");

const DEFAULT_CHAT_ENDPOINT = "http://127.0.0.1:8000/chat";

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: "#07111f",
    autoHideMenuBar: true,
    title: "V-Mate Chat Client",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

ipcMain.handle("chat:send", async (_event, { endpoint, payload }) => {
  const target = endpoint || DEFAULT_CHAT_ENDPOINT;

  const response = await fetch(target, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  let data = null;
  const rawText = await response.text();
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { raw: rawText };
    }
  }

  if (!response.ok) {
    const message =
      (data && data.detail && JSON.stringify(data.detail)) ||
      (data && data.raw) ||
      `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data;
});

ipcMain.handle("app:get-defaults", async () => {
  return {
    endpoint: DEFAULT_CHAT_ENDPOINT
  };
});

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
