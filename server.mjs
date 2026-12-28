import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {randomUUID,createHash} from 'node:crypto'
import readline from 'node:readline'
import {pipeline} from 'node:stream/promises'
const home=process.env.UVR_HOME||'H:/Ultimate Vocal Remover 6'
const data=path.join(process.env.APPDATA,'UVR')
const read=f=>JSON.parse(fs.readFileSync(path.join(data,f+'.json'),'utf8'))
const jobs=new Map()
const folders={'MDX-Net':'MDX_Net_Models','VR Arc':'VR_Models',Demucs:'Demucs_Models/v3_v4_repo'}
const methods={'MDX-Net':'mdx','VR Arc':'vr',Demucs:'demucs'}
const voices=['MDX-Net: MB-Roformer-Kim','MDX-Net: BS-Roformer-Viperx-1297']
const instruments=['Demucs: v4 | htdemucs_ft','Demucs: v4 | htdemucs_6s']
const presets={
 vocals:{models:voices,algorithm:'Average Spec/Average Spec',settings:{overlap_mdx23:'4'}},
 backing:{models:[...voices,'MDX-Net: UVR-MDX-NET Inst HQ 5'],algorithm:'Median Spec/Median Spec'},
 four:{models:instruments,pair:'4 Stem Ensemble',algorithm:'Average',weights:[2,1],settings:{shifts:2,overlap:0.5}},
 six:{models:[instruments[1]],settings:{shifts:2,overlap:0.5,demucs_stems:'All Stems'}}
}
const keys='is_gpu_conversion overlap_mdx23 overlap overlap_mdx shifts segment mdx_segment_size batch_size mdx_batch_size is_tta aggression_setting window_size crop_size is_high_end_process is_post_process post_process_threshold is_primary_stem_only is_secondary_stem_only demucs_stems mdx_stems wav_type_set is_normalization normalize_mode normalize_target_db is_split_mode is_mdx23_combine_stems is_demucs_combine_stems is_denoise is_mdx_c_seg_def is_invert_spec'.split(' ')
function check(ok,msg){if(!ok)throw Error(msg)}
function cli(args,j={}){
 return new Promise((resolve,reject)=>{
  const p=spawn(path.join(home,'UVR_CLI.exe'),args,{cwd:home,windowsHide:true,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}})
  j.log='';j.pid=p.pid
  for(const s of [p.stdout,p.stderr]){s.on('data',b=>{let t=b.toString('utf8');if(t.includes('�'))t=new TextDecoder('gb18030').decode(b);j.log=(j.log+t).slice(-12000)})}
  p.on('error',reject)
  p.on('close',code=>code===0?resolve(j.log):reject(Error('UVR exit '+code+' '+j.log.slice(-1500))))
 })
}
function plan(a,out){
 const p=presets[a.preset??'vocals']
 check(p?.models,'bad preset')
 const m=a.models??p.models
 check(m.length>0&&m.every(x=>typeof x==='string'&&Object.hasOwn(methods,x.split(': ')[0])&&x.includes(': ')),'Use architecture: display name')
 const multi=m.length>1
 const args=['separate','--defaults','--timings','--output',out,'--format',a.format||'WAV','--method',multi?'ensemble':methods[m[0].split(': ')[0]]]
 for(const x of m)args.push('--model',multi?x:x.slice(x.indexOf(': ')+2))
 if(multi){
  const pair=a.pair||(!a.models&&p.pair)||'Vocals/Instrumental'
  args.push('--stem-pair',pair,'--algorithm',a.algorithm||(!a.models&&p.algorithm)||(pair.endsWith('Ensemble')?'Average':'Average Spec/Average Spec'))
  const w=a.weights??(a.models?undefined:p.weights)
  if(w){check(w.length===m.length,'one weight per model');w.forEach((n,i)=>args.push('--weight',m[i]+'='+n))}
 }else check(!a.weights&&!a.algorithm&&!a.pair,'ensemble requires multiple models')
 for(const [k,v] of Object.entries({is_gpu_conversion:true,wav_type_set:'32-bit Float',...(!a.models&&p.settings),...a.settings})){
  check(keys.includes(k)&&['string','number','boolean'].includes(typeof v),'unsupported setting '+k)
  args.push('--set',k+'='+v)
 }
 check(a.inputs?.length,'missing inputs')
 for(const f of a.inputs){check(path.isAbsolute(f)&&/\.(wav|mp3|flac|m4a|ogg|aiff?|opus|aac|wma)$/i.test(f)&&fs.statSync(f).isFile(),'invalid audio');args.push(f)}
 return args
}
function launch(fn){
 check(![...jobs.values()].some(x=>x.state==='running'),'job already running')
 const j={id:randomUUID(),state:'running'}
 jobs.set(j.id,j)
 fn(j).then(()=>j.state='done',e=>{j.state='failed';j.error=e.message})
 return j
}
export function separate(a){
 const base=a.output||path.join(path.dirname(a.inputs[0]),'UVR-exports')
 check(path.isAbsolute(base),'absolute output required')
 const out=path.join(base,'uvr-'+randomUUID())
 const args=plan(a,out)
 if(a.preview)return args
 return launch(async j=>{
  fs.mkdirSync(out,{recursive:true});j.output=out;j.args=args
  await cli(args,j)
  j.files=fs.readdirSync(out,{recursive:true}).filter(x=>/\.(wav|flac|mp3)$/i.test(x)).map(x=>path.join(out,x))
  check(j.files.length,'no audio exported')
 })
}
function catalog(){
 return read('model_catalog_cache').data.models.filter(x=>Object.hasOwn(folders,x.download?.arch)&&
 (x.download.arch!=='Demucs'||/^Demucs v[34]:/.test(x.name)))
}
function target(arch,f){
 check(/^[^\\/:*?"<>|]+\.(yaml|onnx|th|pth|ckpt)$/i.test(f.name),'unsupported model file')
 return path.join(home,'models',folders[arch],arch==='MDX-Net'&&f.name.endsWith('.yaml')?'model_data/mdx_c_configs':'',f.name)
}
async function install(id,j){
 const item=catalog().find(x=>x.id===id)
 check(item,'unknown catalog ID')
 const {arch,files}=item.download
 const pending=[],added=[]
 j.verified=[]
 try{
  for(const f of files){
   const dst=target(arch,f)
   const exists=fs.existsSync(dst)
   const file=exists?dst:dst+'.'+j.id+'.part'
   j.current=f.name;j.bytes=0
   if(!exists){
    check(/^https:\/\/(github\.com|raw\.githubusercontent\.com|huggingface\.co|dl\.fbaipublicfiles\.com)\//.test(f.url),'untrusted host')
    const r=await fetch(f.url,{signal:AbortSignal.timeout(1800000)})
    check(r.ok&&r.url.startsWith('https://'),'download failed '+r.status)
    pending.push({file,dst})
    await pipeline(r.body,async function*(src){
     for await(const b of src){
      j.bytes+=b.length
      check(j.bytes<=(f.size||(f.name.endsWith('.yaml')?2097152:4294967296)),'oversize')
      yield b
     }
    },fs.createWriteStream(file,{flags:'wx'}))
   }
   const size=fs.statSync(file).size
   check(size>0&&(!f.size||size===f.size),'size mismatch '+f.name)
   const h=createHash('sha256')
   for await(const b of fs.createReadStream(file))h.update(b)
   const digest=h.digest('hex')
   check(!f.sha256||digest===f.sha256.toLowerCase(),'checksum mismatch '+f.name)
   j.verified.push({name:f.name,size,digest,hashMatched:!!f.sha256,exists})
  }
  for(const {file,dst} of pending){fs.linkSync(file,dst);added.push(dst)}
 }catch(e){for(const d of added)fs.unlinkSync(d);throw e}
 finally{for(const {file} of pending)if(fs.existsSync(file))fs.unlinkSync(file)}
 j.added=added;j.models=await cli(['list-models'],j)
}
const str={type:'string'},arr={type:'array',items:str,minItems:1}
const tools=[]
const actions=new Map()
function tool(name,description,properties,required,fn){
 tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}})
 actions.set(name,fn)
}
tool('uvr_info','Installed UVR6 model names, presets and allowed per-run settings. Optional GPU detection.',{devices:{type:'boolean'}},[],async a=>{
 const settings=read('settings')
 return {models:await cli(['list-models']),devices:a.devices?await cli(['devices']):undefined,presets,guiValues:Object.fromEntries(keys.filter(k=>k in settings).map(k=>[k,settings[k]]))}
})
tool('uvr_catalog','Search UVR Download Center cache by model, category or ID. Inspect file sources and hashes before installing.',{query:str},[],a=>catalog().filter(x=>[x.id,x.name,x.categories,x.model_type].join(' ').toLowerCase().includes((a.query||'').toLowerCase())).map(x=>({
 id:x.id,name:x.name,arch:x.download.arch,files:x.download.files.map(f=>({name:f.name,size:f.size,present:fs.existsSync(target(x.download.arch,f)),...(a.query?{url:f.url,sha256:f.sha256}:{})}))
})))
tool('uvr_install','Install a trusted UVR catalog ID locally. Never overwrites. Poll uvr_status and confirm display name.',{id:str},['id'],a=>launch(j=>install(a.id,j)))
tool('uvr_separate','Run local UVR6 on absolute audio paths. Presets vocals/backing/four/six or override with ["MDX-Net: name","Demucs: name"]. Custom models replace preset. Pair algorithms use slash, e.g. Average Spec/Average Spec. 4 Stem Ensemble uses one algorithm. Weights only for averages. Settings override defaults for this run. Poll uvr_status. Final stems in output root.',{
 inputs:arr,output:str,preset:{enum:Object.keys(presets),type:'string'},models:arr,pair:str,algorithm:str,weights:{type:'array',items:{type:'integer',minimum:1}},settings:{type:'object',properties:Object.fromEntries(keys.map(k=>[k,{type:['string','boolean','number']}])),additionalProperties:false},format:{type:'string',enum:['WAV','FLAC','MP3']},preview:{type:'boolean'}
},['inputs'],separate)
tool('uvr_status','Poll job by id, or list jobs in this server session.',{id:str},[],a=>{
 if(!a.id)return [...jobs.values()].map(({id,state,output,current})=>({id,state,output,current}))
 check(jobs.has(a.id),'unknown job')
 const j=jobs.get(a.id);return {...j,log:j.log?.slice(-2400)}
})
async function rpc(q){
 if(q.id===undefined)return
 const send=obj=>console.log(JSON.stringify({jsonrpc:'2.0',id:q.id,...obj}))
 try{
  if(q.method==='initialize')return send({result:{protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(q.params.protocolVersion)?q.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'uvr6',version:'1.0.0'}}})
  if(q.method==='ping')return send({result:{}})
  if(q.method==='tools/list')return send({result:{tools}})
  if(q.method!=='tools/call')return send({error:{code:-32601,message:'Unknown method'}})
  const result=await actions.get(q.params.name)(q.params.arguments||{})
  send({result:{content:[{type:'text',text:JSON.stringify(result)}]}})
 }catch(e){send({result:{isError:true,content:[{type:'text',text:e.message}]}})}
}
if(import.meta.main)readline.createInterface({input:process.stdin}).on('line',line=>{
 try{rpc(JSON.parse(line))}catch{console.log(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}))}
})

