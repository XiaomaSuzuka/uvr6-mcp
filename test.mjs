import {spawn} from 'node:child_process'
import readline from 'node:readline'
import assert from 'node:assert/strict'
import path from 'node:path'
const p=spawn(process.execPath,['server.mjs'],{stdio:['pipe','pipe','inherit']})
const lines=readline.createInterface({input:p.stdout})[Symbol.asyncIterator]()
let id=0
async function rpc(method,params){
 p.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id:++id})+'\n')
 const r=JSON.parse((await lines.next()).value)
 assert.equal(r.id,id)
 assert(!r.result.isError,JSON.stringify(r.result))
 return r.result.content?JSON.parse(r.result.content[0].text):r.result
}
const call=(name,a={})=>rpc('tools/call',{name,arguments:a})
try{
 console.log(await rpc('initialize',{protocolVersion:'2025-06-18'}))
 console.log((await rpc('tools/list',{})).tools.map(t=>t.name))
 console.log((await call('uvr_catalog')).length)
 console.log((await call('uvr_info')).models)
 const model=(await call('uvr_catalog',{query:'mdx.melbandroformer'})).find(x=>x.id==='mdx.melbandroformer')
 assert(model.files.every(f=>f.present))
 const jobs=[['uvr_install',{id:model.id}],...process.argv.slice(2).map(preset=>['uvr_separate',{inputs:[path.resolve('noise.wav')],preset}])]
 for(const args of jobs){
  let j=await call(...args)
  while(j.state==='running'){await new Promise(r=>setTimeout(r,1000));j=await call('uvr_status',{id:j.id})}
  console.log(j.state,j.error,j.verified,j.files?.filter(f=>path.dirname(f)===j.output))
  assert.equal(j.state,'done')
 }
}finally{p.stdin.end()}
