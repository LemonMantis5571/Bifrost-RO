// The Node modules the type-checked bot files import. Bifrost does not depend on @types/node, so `npm run typecheck`
// takes what comes from them as it is. Never bundled or executed at runtime.
declare module "node:fs/promises"
declare module "node:path"
