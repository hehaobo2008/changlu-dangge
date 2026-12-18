import { ASSET } from './assets.js';
import a1 from '../assets/audio/dialogue/act1.json' with { type:'json' };
import a2 from '../assets/audio/dialogue/act2.json' with { type:'json' };
import a3 from '../assets/audio/dialogue/act3.json' with { type:'json' };
import a4 from '../assets/audio/dialogue/act4.json' with { type:'json' };
import a5 from '../assets/audio/dialogue/act5.json' with { type:'json' };
const tracks=[a1,a2,a3,a4,a5];

export function createDialogue(audio){
  const box=document.getElementById('captions');
  const saved=new Map(),done=new Set();
  let active=null,frame=0;

  function itemTime(item){
    if(!item)return 0;
    if(item.fallback)return (performance.now()-item.start)/1000;
    if(item.pendingSeek!==null&&item.media.currentTime<item.pendingSeek-.2)return item.pendingSeek;
    return item.media.currentTime;
  }
  function stop(){
    cancelAnimationFrame(frame);box.hidden=true;box.style.opacity='';
    const item=active;active=null;
    if(!item)return;
    audio.duck(false);
    const cleanup=()=>{item.media.pause();item.media.removeAttribute('src');item.media.load();item.node?.disconnect();item.gain?.disconnect();};
    if(item.gain){item.gain.gain.setTargetAtTime(0,audio.ctx.currentTime,.07);setTimeout(cleanup,350);}
    else cleanup();
    item.onEnd?.();
  }
  function pause(save=true){
    if(!active)return;
    const item=active;
    if(save&&!item.complete){
      const t=itemTime(item),end=item.cues.at(-1)[1];
      if(t>.08&&t<end-.12)saved.set(item.index,t);
    }
    stop();
  }
  function setVolume(v){
    if(!active)return;
    const vol=Math.max(0,Math.min(1,v));
    active.volume=vol;
    if(active.gain&&audio.ctx){
      active.gain.gain.setTargetAtTime(vol,audio.ctx.currentTime,.06);
    }
    active.media.volume=vol;
    audio.duck(vol>.15);
    box.style.opacity=vol.toFixed(3);
    box.hidden=vol<=.02||!active.last;
  }
  function play(index,complete=false,onEnd,{startAt=0,volume=1}={}){
    stop();
    const cues=tracks[index],media=new Audio(ASSET('/assets/audio/dialogue/act'+(index+1)+'.mp3'));
    const vol=Math.max(0,Math.min(1,volume));
    const item=active={media,cues,last:null,start:performance.now()-startAt*1000,lastTick:performance.now(),lastAudioTime:startAt,onEnd,index,complete,volume:vol,pendingSeek:startAt>0?startAt:null};
    if(startAt>0){
      const seek=()=>{
        if(active!==item)return;
        try{if(Math.abs(media.currentTime-startAt)>.2)media.currentTime=startAt;}catch{}
        if(Math.abs(media.currentTime-startAt)<=.2)item.pendingSeek=null;
      };
      media.addEventListener('seeked',()=>{if(active===item&&media.currentTime>=startAt-.25)item.pendingSeek=null;},{once:true});
      if(media.readyState>=1)seek();
      else media.addEventListener('loadedmetadata',seek,{once:true});
    }
    media.volume=vol;
    if(audio.ctx){
      item.node=audio.ctx.createMediaElementSource(media);item.gain=audio.ctx.createGain();
      item.gain.gain.value=vol;
      item.node.connect(item.gain);item.gain.connect(audio.voiceBus);audio.duck(vol>.15);
      media.play().catch(()=>{item.fallback=true;});
    }else item.fallback=true;
    function update(){
      if(active!==item)return;
      if(media.currentTime>item.lastAudioTime+.02){item.lastTick=performance.now();item.lastAudioTime=media.currentTime;item.pendingSeek=null;}
      if(!item.fallback&&performance.now()-item.lastTick>1400){
        item.fallback=true;item.start=performance.now()-Math.max(startAt,media.currentTime)*1000;media.pause();item.pendingSeek=null;
      }
      const time=itemTime(item);
      if(media.ended||time>=cues.at(-1)[1]+.12){
        if(!complete){done.add(index);saved.delete(index);}
        stop();return;
      }
      const cue=cues.find(c=>c[0]<=time&&c[1]+.06>time);
      if(cue!==item.last){
        item.last=cue;
        if(cue){box.firstElementChild.textContent=cue[2];box.lastElementChild.textContent=cue[3];}
      }
      box.style.opacity=item.volume.toFixed(3);
      box.hidden=!cue||item.volume<=.02;
      frame=requestAnimationFrame(update);
    }
    media.addEventListener('error',()=>{item.fallback=true;item.start=performance.now()-Math.max(startAt,media.currentTime)*1000;item.pendingSeek=null;},{once:true});
    update();
  }
  const canResume=i=>saved.has(i)&&!done.has(i);
  function resume(index,volume=1){
    if(!canResume(index))return false;
    const startAt=saved.get(index);saved.delete(index);
    play(index,false,null,{startAt,volume});
    return true;
  }
  function resetProgress(){saved.clear();done.clear();stop();}
  return {play,stop,pause,resume,canResume,setVolume,resetProgress,currentTime:()=>itemTime(active),get active(){return active;},get saved(){return saved;},duration:i=>tracks[i].at(-1)[1]};
}
