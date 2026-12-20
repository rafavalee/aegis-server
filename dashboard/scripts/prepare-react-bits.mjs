import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin='https://raw.githubusercontent.com/DavidHDev/react-bits/';
const ref=encodeURIComponent(process.env.REACT_BITS_REF || 'main');
const dir='src/ts-default/Backgrounds/Topography/';
const inputs=[
  [dir+'Topography.tsx','dashboard/react-bits/Topography.tsx','462da6f3c35e4d473dd65364c60fcc2a7d1c079a3fb291ec570227f557a5ab29'],
  [dir+'Topography.css','dashboard/react-bits/Topography.css','d1364beeb385ab74d15411271637282074d0fd2f84a350288c71d7dc328c5a35'],
  ['LICENSE.md','dashboard/public/react-bits-license.txt','4bdd1fa59a6b7d5954bc3b213dbc34e455c635a94bbcecf9293553797d0fad02']
];
const digest=b=>createHash('sha256').update(b).digest('hex');
for(const [source,target,expected] of inputs){
  let bytes;
  try {bytes=await readFile(target);} catch(e){if(e.code!=='ENOENT')throw e;}
  if(!bytes){
    const res=await fetch(origin+ref+'/'+source,{signal:AbortSignal.timeout(30000)});
    if(!res.ok) throw Error(source+' HTTP '+res.status);
    bytes=Buffer.from(await res.arrayBuffer());
  }
  if(digest(bytes)!==expected) throw Error('Review upstream changes before updating '+target);
  await mkdir(target.slice(0,target.lastIndexOf('/')),{recursive:true});
  await writeFile(target,bytes);
}
