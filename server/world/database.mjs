// Native receipts are checked asynchronously; no online inventory or Zeny row is edited by the host.
import { runSql } from '../docker.mjs'
export async function gameQuery(root,statement){
  const rows=await runSql(statement,{cwd:root,flags:['--skip-column-names','--batch'],timeout:10_000}).catch(()=>{throw new Error('Game receipt verification is unavailable')})
  return rows.trim().split(/\r?\n/).filter(Boolean).map(line=>line.split('\t'))
}
