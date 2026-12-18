import * as THREE from 'three';
import {launchExhaust} from '../launch_exhaust.js';
import {makeStars,softenSky} from './world.js';
import {makeLunarWorld} from './lunar.js';
import {DURATION,SWITCH_TIME,smooth,flightPose,lunarTiltProgress} from './choreography.js';

export {DURATION,SWITCH_TIME};
const origin=new THREE.Vector3(102,0,-1760);

export async function createEarthEnding({renderer,scene,camera,paper,sky,rocket,port,cloudAtlas,glowTexture,gltfLoader,lowQuality=false}){
 softenSky(sky.mat);
 const stars=makeStars();
 const lunar=await makeLunarWorld({renderer,gltfLoader,glowTexture,lowQuality});
 stars.visible=false;scene.add(stars);
 const point=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTexture,color:'#fff0cd',transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));
 point.position.set(0,10,0);point.userData.noNormal=true;point.name='Rocket distant light';rocket?.add(point);
 const materials=[];
 rocket?.traverse(o=>{if(o.isMesh)for(const m of (Array.isArray(o.material)?o.material:[o.material])){
  if(m&&!materials.some(r=>r.m===m))materials.push({m,opacity:m.opacity,transparent:m.transparent});
 }});
 const caption=document.querySelector('#earthCaption'),title=document.querySelector('#earthTitle'),line=document.querySelector('#earthLine');
 const exhaust=rocket?launchExhaust(rocket,port,cloudAtlas):null;
 let active=false,time=0,initial=null,metrics={};
 function resize(width,height){
  if(!active)return;
  lunar.resize(width,height);
  if(time>=SWITCH_TIME){
   lunar.poseArrival(lunarTiltProgress(time),width/Math.max(1,height),1);
  }
 }
 function update(t){
  if(!active)return;
  time=Math.min(DURATION,Math.max(0,t));
  const flight=flightPose(Math.min(time,SWITCH_TIME));
  const inLunar=time>=SWITCH_TIME;
  scene.visible=!inLunar;stars.visible=!inLunar;
  if(!inLunar){
   if(rocket){
    rocket.position.copy(origin).setY(flight.rocket);rocket.scale.setScalar(1);rocket.rotation.set(0,0,0);rocket.visible=flight.fade>0;
    for(const {m,opacity,transparent} of materials){
     const blend=transparent||flight.fade<1;
     if(m.transparent!==blend){m.transparent=blend;m.needsUpdate=true;}
     m.opacity=opacity*flight.fade;
    }
    point.scale.setScalar(58);point.material.opacity=smooth(6,8,time)*flight.fade*.76;
   }
   const blend=smooth(0,1.2,time);
   const bearing=THREE.MathUtils.lerp(.22,Math.atan2(.6,.8),smooth(4.1,7.5,time));
   camera.clearViewOffset();camera.position.copy(origin).add(new THREE.Vector3(Math.sin(bearing)*flight.range,flight.camera,Math.cos(bearing)*flight.range));
   camera.position.lerp(initial.position,1-blend);camera.up.set(0,1,0);
   camera.lookAt(origin.x,flight.rocket+30+9*(1-smooth(2.1,4.1,time)),origin.z);
   camera.quaternion.slerp(initial.quaternion,1-blend);
   camera.far=160000;camera.fov=THREE.MathUtils.lerp(initial.fov,52,blend);camera.updateProjectionMatrix();camera.updateMatrixWorld();
   exhaust?.update(time,camera,flight.fade);
   sky.group.visible=true;sky.group.position.copy(camera.position);
   sky.mat.uniforms.vacuumFade.value=smooth(6.8,9.25,time);sky.mat.uniforms.upperAtmosphere.value=smooth(4.2,6.8,time);
   stars.position.copy(camera.position);stars.material.opacity=smooth(6.8,9.25,time)*.85;
   const clearAir=smooth(4.1,7.3,time);
   scene.fog.near=THREE.MathUtils.lerp(85,8000,clearAir);scene.fog.far=THREE.MathUtils.lerp(310,50000,clearAir);
   paper.paperPass.uniforms.ink.value=THREE.MathUtils.lerp(initial.ink,.14,smooth(0,3,time));
   paper.paperPass.uniforms.grainAmount.value=.025;
   metrics={stage:'launch',time,rocketHeight:flight.rocket,cameraHeight:flight.camera,rocketOpacity:flight.fade,oldPropsVisible:true};
  }else{
   if(rocket)rocket.visible=false;
   const size=renderer.getSize(new THREE.Vector2());
   const u=lunarTiltProgress(time);
   lunar.poseArrival(u,size.x/Math.max(1,size.y),1);
   metrics={stage:'lunar',time,tilt:u,rocketOpacity:0,oldPropsVisible:false,drag:lunar.getDragState()};
  }
  renderer.toneMappingExposure=1.04;
  const show=time>=16.6;caption.hidden=!show;caption.setAttribute('aria-hidden',String(!show));
  title.style.opacity=String(smooth(16.6,18.0,time));line.style.opacity=String(smooth(17.6,19.0,time));
 }
 function render(){
  if(!active)return;
  if(time>=SWITCH_TIME)lunar.render();
  else paper.render();
 }
 function begin(){
  if(active)reset();
  initial={position:camera.position.clone(),quaternion:camera.quaternion.clone(),fov:camera.fov,far:camera.far,
   pixelRatio:renderer.getPixelRatio(),exposure:renderer.toneMappingExposure,
   ink:paper.paperPass.uniforms.ink.value,grain:paper.paperPass.uniforms.grainAmount.value};
  active=true;time=0;lunar.resetView();
  const size=renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(document.body.dataset.quality==='economy'?initial.pixelRatio:Math.min(2,Math.max(1.5,devicePixelRatio)));
  renderer.setSize(size.x,size.y,false);paper.setSize(size.x,size.y);lunar.resize(size.x,size.y);
  update(0);
 }
 function enterLunar(){
  if(!active)begin();
  lunar.resetView();
  update(DURATION);
 }
 function tickLunar(dt){
  if(!active||time<SWITCH_TIME)return;
  lunar.tick(dt);
  metrics={stage:'lunar',time:DURATION,tilt:1,rocketOpacity:0,oldPropsVisible:false,drag:lunar.getDragState()};
 }
 function reset(){
  if(!active)return;
  active=false;time=0;lunar.resetView();exhaust?.reset();scene.visible=true;stars.visible=false;point.material.opacity=0;
  sky.mat.uniforms.vacuumFade.value=0;sky.mat.uniforms.upperAtmosphere.value=0;
  for(const {m,opacity,transparent} of materials){m.opacity=opacity;m.transparent=transparent;m.needsUpdate=true;}
  if(rocket){rocket.position.set(102,7,-1760);rocket.rotation.set(0,0,0);rocket.scale.setScalar(1);}
  camera.up.set(0,1,0);camera.clearViewOffset();camera.far=initial.far;camera.updateProjectionMatrix();
  renderer.toneMappingExposure=initial.exposure;
  renderer.setPixelRatio(initial.pixelRatio);
  const size=renderer.getSize(new THREE.Vector2());renderer.setSize(size.x,size.y,false);paper.setSize(size.x,size.y);
  paper.paperPass.uniforms.ink.value=initial.ink;paper.paperPass.uniforms.grainAmount.value=initial.grain;
  caption.hidden=true;caption.setAttribute('aria-hidden','true');
 }
 // Warm-compile the 3D Lunar Station & dusk Earth behind the loading screen.
 const lOutput=lunar.paper.composer.renderToScreen;
 lunar.paper.composer.renderToScreen=false;lunar.resize(160,90);lunar.poseArrival(1,16/9,1);
 lunar.render();
 await renderer.compileAsync?.(lunar.scene,lunar.camera);
 lunar.paper.composer.renderToScreen=lOutput;renderer.setRenderTarget(null);

 return {begin,update,render,reset,resize,enterLunar,tickLunar,lunar,
  world:{earth:lunar.earth,clouds:lunar.earth},
  addDrag:(dx,dy)=>lunar.addDrag(dx,dy),
  nudgePath:d=>lunar.nudgePath(d),
  resetView:()=>lunar.resetView(),
  get active(){return active},
  get inOrbit(){return active&&time>=SWITCH_TIME},
  get inLunar(){return active&&time>=SWITCH_TIME},
  get camera(){return active&&time>=SWITCH_TIME?lunar.camera:camera},
  get pixelRatio(){return document.body.dataset.quality==='economy'?initial?.pixelRatio||1:Math.min(2,Math.max(1.5,devicePixelRatio))},
  get metrics(){return {...metrics}}
 };
}
