import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {scenePaintings} from '../src/painted_assets.js';

const hash=data=>createHash('sha256').update(data).digest('hex');
const mime={'.glb':'model/gltf-binary','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.bin':'application/octet-stream'};
// Small, content-addressed transfers also work on hosts that ignore Range.
// Compression is lossless: the client checks the original file's SHA-256.
export function buildAssetTransport(dist){
  const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>
    e.isDirectory()?(e.name==='transfer'?[]:walk(path.join(dir,e.name))):[path.join(dir,e.name)]);
  const assets={},parts=new Map(),wholeFiles=new Set();
  const folder=path.join(dist,'assets','transfer');
  fs.mkdirSync(folder,{recursive:true});
  for(const file of walk(path.join(dist,'assets')).filter(f=>mime[path.extname(f)])){
    const source=fs.readFileSync(file),packed=gzipSync(source,{level:9});
    const compressed=packed.length<source.length*.95,body=compressed?packed:source;
    const chunks=[];
    for(let offset=0;offset<body.length;offset+=128*1024){
      const data=body.subarray(offset,offset+128*1024),sha256=hash(data);
      const relative='assets/transfer/'+sha256+'.bin';
      fs.writeFileSync(path.join(dist,relative),data);
      chunks.push({file:relative,bytes:data.length,sha256});parts.set(relative,data.length);
    }
    // A compressed whole file costs one request on normal networks. Keep the
    // individually verified pieces for interrupted transfers.
    let packedFile;
    if(compressed&&chunks.length>1){
      packedFile='assets/transfer/'+hash(body)+'.gz.bin';
      fs.writeFileSync(path.join(dist,packedFile),body);
      wholeFiles.add(packedFile);
    }
    assets['/'+path.relative(dist,file).replaceAll('\\','/')]={
      bytes:source.length,sha256:hash(source),mime:mime[path.extname(file)],
      encoding:compressed?'gzip':'identity',chunks,...(packedFile?{packedFile}:{}),
    };
  }
  // Every opening uses these small images. Grouping them removes dozens of
  // network round trips while retaining the verified individual files.
  let images=[],bytes=0;
  function writeImages(){
    if(!images.length)return;
    const body=Buffer.concat(images.map(item=>item.data));
    const file='assets/transfer/images-'+hash(body)+'.bin';
    fs.writeFileSync(path.join(dist,file),body);wholeFiles.add(file);
    for(const item of images)assets[item.name].bundle={file,offset:item.offset};
    images=[];bytes=0;
  }
  const openingImages=[
    ...['glow','smoke','star','shadow'].map(name=>'/assets/textures/'+name+'.png'),
    ...scenePaintings.map(name=>'/assets/painted/'+name+'.webp'),
  ];
  for(const name of openingImages){
    const data=fs.readFileSync(path.join(dist,name.slice(1)));
    if(bytes+data.length>1024*1024)writeImages();
    images.push({name,data,offset:bytes});bytes+=data.length;
  }
  writeImages();
  const manifest={version:1,assets};
  fs.writeFileSync(path.join(dist,'asset-manifest.json'),JSON.stringify(manifest));
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
    if(entry.isFile() && /^(?:images-)?[a-f0-9]{64}(?:\.gz)?\.bin$/.test(entry.name) &&
       !parts.has('assets/transfer/'+entry.name)&&!wholeFiles.has('assets/transfer/'+entry.name)){
      fs.unlinkSync(path.join(folder,entry.name));
    }
  }
  console.log('Lossless asset transport:',Object.keys(assets).length,'assets,',parts.size,'parts,',
    (Array.from(parts.values()).reduce((a,b)=>a+b,0)/1048576).toFixed(1)+' MiB');
  return manifest;
}
