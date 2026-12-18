import {scenePaintings,detailPaintings} from '../src/painted_assets.js';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '..');
const dist = path.join(root, 'dist');
const appJs = path.join(dist, 'app.js');
if (!fs.existsSync(appJs)) throw new Error('run tools/build_h5.mjs first');
const js = fs.readFileSync(appJs, 'utf8');
const css0 = ['style.css','folio.css'].map(n=>fs.readFileSync(path.join(root,'src',n),'utf8')).join('\n');
const html0 = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');

const files = [
  ...fs.readdirSync(path.join(root,'assets/audio/dialogue')).map(f=>'assets/audio/dialogue/'+f),
  'assets/audio/bgm.mp3',
  ...['rural','town','city','rail','future','earth'].map(n=>'assets/painted/folio-'+n+'.webp'),
  'assets/painted/book-cover.webp',
  ...['earth.jpg','clouds.jpg','night.jpg','lunar_gravel_diff.webp','lunar_moon02_nor.webp','lunar_meteor_nor.webp','lunar_rocks.bin'].map(f=>`assets/earth/${f}`),
  ...['rural','town','city','rail','future','lunar'].map(f => `assets/zones/${f}.glb`),
  ...['rickshaw','car','green_train','hsr','harmony','rocket','future_metro'].map(f => `assets/vehicles/${f}.glb`),
  ...[...scenePaintings,...detailPaintings].map(name => `assets/painted/${name}.webp`),
  ...['cloud.png','glow.png','star.png','smoke.png','shadow.png','grain.png','ink.png','seal.png'].map(f => `assets/textures/${f}`),
];
const mime = (p) => p.endsWith('.mp3') ? 'audio/mpeg' : p.endsWith('.json') ? 'application/json' : p.endsWith('.woff') ? 'font/woff' : p.endsWith('.glb') ? 'model/gltf-binary' : p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
const map = {};
for (const rel of files) {
  const buf = fs.readFileSync(path.join(root, rel));
  map['/' + rel] = `data:${mime(rel)};base64,${buf.toString('base64')}`;
}
const dataCSS = (p) => {
  const rel = p.replace(/^(?:\.\/|\/)/, '');
  return `data:${mime(rel)};base64,${fs.readFileSync(path.join(root, rel)).toString('base64')}`;
};
let css = css0.replace(/url\(['"]?((?:\.\/|\/)assets\/[^)'"]+)['"]?\)/g, (_, p) => `url('${dataCSS(p)}')`);
const fontNotices=['mashanzheng','zcoolqingkehuangyou'].map(family=>
  fs.readFileSync(path.join(root,'assets','sources','lettering',family+'-OFL.txt'),'utf8')).join('\n\n');
let html = html0
  .replace('</head>',()=>'<script type="text/plain" id="font-licenses">'+fontNotices+'</script>\n<script type="text/plain" id="earth-credits">'+['CLOUDS-CREDIT.txt','EARTH-CREDIT.txt'].map(f=>fs.readFileSync(path.join(root,'assets','earth',f),'utf8')).join('\n\n')+'</script>\n</head>')
  .replace(/<link rel="icon" href="[^"]+">/, `<link rel="icon" href="${map['/assets/textures/seal.png']}">`)
  .replace(/<link rel="stylesheet" href="\.\/style\.css">/, `<style>\n${css}\n</style>`)
  .replace(/src="\/assets\/textures\/seal\.png"/g, `src="${map['/assets/textures/seal.png']}"`);
const payload = `window.__ASSET_MAP = ${JSON.stringify(map)};\n${js}`.replace(/<\/script/gi, '<\/script');
html = html.replace('<script src="./app.js"></script>', () => `<script>\n${payload}\n</script>`);
const out = path.join(dist, '山河织路-离线单文件.html');
// A viewer opening the file during a rebuild must always see a complete book.
const pending=out+'.'+process.pid+'.tmp';
try{
  fs.writeFileSync(pending,html);
  fs.renameSync(pending,out);
}finally{fs.rmSync(pending,{force:true});}
console.log('OFFLINE', (fs.statSync(out).size / 1048576).toFixed(1) + 'MB', out);
