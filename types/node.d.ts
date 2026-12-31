// The Node modules and globals the type-checked files use. Bifrost does not depend on @types/node, so
// `npm run typecheck` takes what comes from them as it is. Never bundled or executed at runtime.
declare module "node:assert/strict"
declare module "node:child_process"
declare module "node:crypto"
declare module "node:events"
declare module "node:fs"
declare module "node:fs/promises"
declare module "node:http"
declare module "node:net"
declare module "node:os"
declare module "node:path"
declare module "node:readline"
declare module "node:readline/promises"
declare module "node:stream"
declare module "node:stream/promises"
declare module "node:timers/promises"
declare module "node:url"
declare module "node:util"
declare module "node:zlib"

declare var process: any
declare var Buffer: any
type Buffer = any
declare var global: any
// The files run in both worlds are checked with the browser's timers, which are numbers; Node's can be let go of.
interface Number {
  unref?(): any
}

declare function setImmediate(callback: (...args: any[]) => void, ...args: any[]): any

interface ImportMeta {
  dirname: string
  filename: string
}
