import {separate} from './server.mjs'
import path from 'node:path'
for(const preset of ['vocals','four']){
 let j=separate({inputs:[path.resolve('noise.wav')],preset})
 while(j.state==='running')await new Promise(r=>setTimeout(r,500))
 console.log(j.state,j.files,j.log.slice(-800))
}
