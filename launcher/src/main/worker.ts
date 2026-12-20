// The main process's side of the worker (worker/worker.mjs): starts it as a Node process from Electron's own
// program, sends it requests and waits for the answers, and hands its events and output to whoever listens.
import { type ChildProcess, fork } from "node:child_process"
import type { HostEvent } from "./events"

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

export interface WorkerOptions {
  script: string
  root: string
  env: NodeJS.ProcessEnv
  onEvent: (event: HostEvent) => void
  onOutput: (text: string) => void
  onExit: (code: number | null) => void
}

export class Worker {
  #child?: ChildProcess
  #next = 1
  #pending = new Map<number, Pending>()
  #ready?: Promise<void>

  constructor(private options: WorkerOptions) {}

  start(): Promise<void> {
    if (this.#ready) return this.#ready
    const { script, root, env, onEvent, onOutput, onExit } = this.options
    // ELECTRON_RUN_AS_NODE makes Electron's program a plain Node, here and in every process Bifrost starts from it
    // with process.execPath (the bot players).
    const child = fork(script, [root], {
      cwd: root,
      execPath: process.execPath,
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    })
    this.#child = child
    child.stdout?.setEncoding("utf8").on("data", onOutput)
    child.stderr?.setEncoding("utf8").on("data", onOutput)
    this.#ready = new Promise((resolve, reject) => {
      let becameReady = false
      const rejectPending = (message: string) => {
        for (const pending of this.#pending.values()) pending.reject(new Error(message))
        this.#pending.clear()
      }
      child.on("error", error => {
        rejectPending(`Bifrost's worker hit an error: ${error.message}`)
        if (!becameReady) reject(error)
      })
      child.on("message", (message: { id?: number; result?: unknown; error?: string; event?: HostEvent; ready?: boolean }) => {
        if (message.ready) {
          becameReady = true
          resolve()
        }
        if (message.event) onEvent(message.event)
        if (typeof message.id === "number") {
          const pending = this.#pending.get(message.id)
          this.#pending.delete(message.id)
          if (message.error !== undefined) pending?.reject(new Error(message.error))
          else pending?.resolve(message.result)
        }
      })
      child.once("exit", code => {
        rejectPending("Bifrost's worker stopped.")
        this.#child = undefined
        this.#ready = undefined
        if (!becameReady) reject(new Error(`Bifrost's worker stopped before it was ready (status ${code}).`))
        onExit(code)
      })
    })
    return this.#ready
  }

  async request<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    await this.start()
    const child = this.#child
    if (!child || !child.connected) throw new Error("Bifrost's worker is not connected.")
    const id = this.#next++
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            if (!this.#pending.delete(id)) return
            reject(new Error(`Request "${method}" timed out.`))
          }, timeoutMs)
        : undefined
      const clear = () => { if (timer) clearTimeout(timer) }
      this.#pending.set(id, {
        resolve: value => { clear(); resolve(value as T) },
        reject: error => { clear(); reject(error) },
      })
      try {
        child.send({ id, method, params }, error => {
          if (!error) return
          const pending = this.#pending.get(id)
          if (!pending) return
          this.#pending.delete(id)
          pending.reject(error)
        })
      } catch (error) {
        const pending = this.#pending.get(id)
        if (!pending) return
        this.#pending.delete(id)
        pending.reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  get running(): boolean {
    return Boolean(this.#child)
  }

  // Ends the worker: it stops the host itself when its channel closes, and is killed if it has not after a while.
  async close(timeoutMs = 15_000): Promise<void> {
    const child = this.#child
    if (!child) return
    const exited = new Promise<void>(resolve => child.once("exit", () => resolve()))
    child.disconnect?.()
    const timer = setTimeout(() => child.kill(), timeoutMs)
    await exited
    clearTimeout(timer)
  }
}
