// Runs `docker` for a host that is already playing. The web server, the admin page and the spectator streams
// share one process, so nothing here may wait for Docker the way spawnSync does: players would get no game files
// meanwhile, and a Docker that hangs would hang the whole host with it.
import { spawn } from "node:child_process"

/**
 * Runs `docker` with `args` and resolves, never rejects, to what spawnSync would answer: { status, stdout, stderr },
 * with `error` when it could not run or took longer than `timeout` milliseconds.
 * @param {string[]} args
 * @param {{ cwd?: string, input?: string, timeout?: number, command?: string }} [options]
 * @returns {Promise<{ status: number | null, stdout: string, stderr: string, error?: Error }>}
 */
export function runDocker(args, { cwd, input, timeout = 30_000, command = "docker" } = {}) {
  return new Promise(resolve => {
    const out = [], err = []
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    const finish = result => {
      clearTimeout(timer)
      resolve({ stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), ...result })
    }
    const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    // Heard before anything else is touched: with no file handles left there are no pipes at all, only this error,
    // and an error nobody hears ends the host.
    child.once("error", error => finish({ status: null, error }))
    if (!child.stdout) return
    timer = setTimeout(() => {
      child.kill("SIGKILL")
      finish({ status: null, error: new Error(`Docker did not answer within ${Math.round(timeout / 1000)} seconds.`) })
    }, timeout)
    child.stdout.on("data", chunk => out.push(chunk))
    child.stderr.on("data", chunk => err.push(chunk))
    child.once("close", status => finish({ status }))
    // A command that ends before it has read everything closes the pipe; its status says what went wrong.
    child.stdin.on("error", () => {})
    child.stdin.end(input ?? "")
  })
}

/**
 * Runs SQL in the game's database and resolves to what `mariadb` prints; `flags` choose its format.
 * @param {string} sql
 * @param {{ cwd?: string, flags?: string[], timeout?: number }} [options]
 */
export async function runSql(sql, { cwd, flags = ["--batch"], timeout } = {}) {
  const result = await runDocker([
    "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db", "mariadb", ...flags, "--user=ragnarok", "ragnarok",
  ], { cwd, input: sql, timeout })
  if (result.error) throw new Error(`Database command failed: ${result.error.message}`)
  if (result.status !== 0) throw new Error(result.stderr.trim() || "Could not reach the Bifrost MariaDB container.")
  return result.stdout
}
