// Native receipts are checked asynchronously; no online inventory or Zeny row is edited by the host.
import { spawn } from 'node:child_process'
export function gameQuery(root,statement){return new Promise((resolve,reject)=>{
 const child=spawn('docker',['compose','exec','-T','-e','MYSQL_PWD=ragnarok','db','mariadb','--user=ragnarok','-N','-B','ragnarok'],{cwd:root,stdio:['pipe','pipe','pipe'],timeout:10000})
 let stdout=''
 child.stdout.on('data',bytes=>{stdout+=bytes});child.stderr.resume()
 child.on('error',reject);child.on('close',code=>code?reject(new Error('Game receipt verification is unavailable')):resolve(stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>line.split('\t'))))
 child.stdin.on('error',()=>{});child.stdin.end(statement)
})}
