const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("vmate", {
  sendChat: (endpoint, payload) => ipcRenderer.invoke("chat:send", { endpoint, payload }),
  getDefaults: () => ipcRenderer.invoke("app:get-defaults")
});
