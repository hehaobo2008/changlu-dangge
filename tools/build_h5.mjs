import {scenePaintings,detailPaintings} from '../src/painted_assets.js';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {buildAssetTransport} from './asset_transport.mjs';
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
await build({
  entryPoints: [path.join(root, 'src/bootstrap.js')],
  bundle: true, format: 'iife', target: 'es2020', outfile: path.join(dist, 'app.js'),
  logLevel: 'warning', sourcemap: false, minify: true,
});
const copy = (rel) => {
  const src = path.join(root, rel), dst = path.join(dist, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
};
const cssText = ['style.css', 'folio.css'].map(n => fs.readFileSync(path.join(root, 'src', n), 'utf8')).join('\n');
fs.writeFileSync(path.join(dist, 'style.css'), cssText);
const cssHash = createHash('sha256').update(cssText).digest('hex').slice(0, 8);
const appHash = createHash('sha256').update(fs.readFileSync(path.join(dist, 'app.js'))).digest('hex').slice(0, 8);
const opening = await build({
  entryPoints:[path.join(root,'src','online_opening.js')],bundle:true,write:false,
  format:'iife',target:'es2020',minify:true,
});
const coverPreview=fs.readFileSync(path.join(root,'assets/painted/book-cover-thumbnail.webp')).toString('base64');
const coverStyle=`#prologue .book-cloth{background-image:url('./assets/painted/book-cover.webp'),url('data:image/webp;base64,${coverPreview}');background-size:100% 100%;background-position:center;background-repeat:no-repeat}`;
const waitStyle='#onlineLoadNote{position:absolute;z-index:6;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 28px);margin:0;padding:7px 13px;border-radius:6px;background:rgba(9,19,33,.84);color:#f5f0e5;text-align:center;font:14px/1.55 var(--sans);pointer-events:none}';
const htmlText = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8')
  .replace('<!-- online-load-note -->','<p id="onlineLoadNote" role="note">（线上版本加载时间长，请耐心等待或用本地文件进行观赏和游览）</p>')
  .replace('<link rel="stylesheet" href="./style.css">', () => `<style data-version="${cssHash}">${cssText}\n${coverStyle}\n${waitStyle}</style>`)
  .replace('<script src="./app.js"></script>', () => `<script id="opening-book">${opening.outputFiles[0].text}</script>\n<script src="./app.js?v=${appHash}"></script>`);
fs.writeFileSync(path.join(dist, 'index.html'), htmlText);
const zones = ['rural','town','city','rail','future'];
const allZoneFiles = [...zones,'lunar'];
const vehicles = ['rickshaw','car','green_train','hsr','harmony','rocket','future_metro'];
const textures = ['cloud.png','glow.png','star.png','smoke.png','shadow.png','grain.png','ink.png','seal.png'];
copy('assets/fonts/shanhe-titles.woff');
copy('assets/fonts/note-handwriting.woff');
for(const family of ['mashanzheng','zcoolqingkehuangyou']){
  fs.copyFileSync(path.join(root,'assets','sources','lettering',family+'-OFL.txt'),path.join(dist,'assets','fonts',family+'-OFL.txt'));
}
for (const f of allZoneFiles) copy(`assets/zones/${f}.glb`);
for (const f of vehicles) copy(`assets/vehicles/${f}.glb`);
const plates=new Set([...scenePaintings,...detailPaintings].map(name=>name+'.webp'));
for(const name of [...zones,'earth'])plates.add('folio-'+name+'.webp');
plates.add('book-cover.webp');
for(const file of fs.readdirSync(path.join(root,'assets/audio/dialogue')))copy('assets/audio/dialogue/'+file);
copy('assets/audio/bgm.mp3');
for (const f of plates) copy(`assets/painted/${f}`);
// This build directory may still hold the scene additions from earlier local tests.
for(const f of fs.readdirSync(path.join(dist,'assets','painted'))){
  if(f.endsWith('.webp')&&!plates.has(f))fs.unlinkSync(path.join(dist,'assets','painted',f));
}

for (const f of ['grass_bermuda_01','weed_plant_02','rural_broadleaf']) fs.rmSync(path.join(dist,'assets','vegetation',f+'.glb'),{force:true});
for (const f of textures) copy(`assets/textures/${f}`);
for(const f of ['earth.jpg','clouds.jpg','night.jpg','lunar_gravel_diff.webp','lunar_moon02_nor.webp','lunar_meteor_nor.webp','lunar_rocks.bin','CLOUDS-CREDIT.txt','EARTH-CREDIT.txt'])copy(`assets/earth/${f}`);
buildAssetTransport(dist);
const total = fs.readdirSync(path.join(dist,'assets','zones')).reduce((a,f)=>a+fs.statSync(path.join(dist,'assets','zones',f)).size,0);
console.log('H5 built to dist · zones', (total/1048576).toFixed(1)+'MB');
