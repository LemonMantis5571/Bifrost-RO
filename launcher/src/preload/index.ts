// The bridge between the app's window and its main process: the window gets `window.bifrost` with the state,
// state changes, the actions its buttons send and the logs, and nothing else of Electron or Node.
import { contextBridge, ipcRenderer } from "electron"
import type { Action, AdminMethod, LauncherApi, LauncherState } from "../shared/api"

const api: LauncherApi = {
  state: () => ipcRenderer.invoke("state"),
  onState(listener) {
    const handler = (_event: unknown, state: LauncherState) => listener(state)
    ipcRenderer.on("state", handler)
    return () => ipcRenderer.removeListener("state", handler)
  },
  act: (action: Action) => ipcRenderer.invoke("act", action),
  logs: () => ipcRenderer.invoke("logs"),
  gameServerLog: () => ipcRenderer.invoke("game-server-log"),
  adminApi: <T = unknown>(method: AdminMethod, path: string, body?: unknown) =>
    ipcRenderer.invoke("admin-api", method, path, body) as Promise<T>,
  backupDatabase: () => ipcRenderer.invoke("backup-database"),
}

contextBridge.exposeInMainWorld("bifrost", api)
