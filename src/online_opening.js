import {openBook} from './opening.js';

// The first two pages need only HTML and the book animation. The same book
// hands its current page to the renderer once the first live scene is ready.
const intro=document.getElementById('prologue');
if(intro && getComputedStyle(document.documentElement).display!=='none'){
  const loading=document.getElementById('loading');
  const note=document.getElementById('onlineLoadNote');
  if(note)intro.appendChild(note);
  loading.classList.add('hidden');loading.inert=true;
  intro.hidden=false;intro.inert=false;
  document.body.dataset.mode='prologue';
  let available=false,frame=0,previous=performance.now();
  let refresh=()=>{};
  const opening={
    turn:()=>{},
    takeOver(refreshPicture,onTurn){
      cancelAnimationFrame(frame);
      note?.remove();
      refresh=refreshPicture;this.turn=onTurn;available=true;
      return book;
    },
    cancel(){
      cancelAnimationFrame(frame);book.dispose();
      note?.remove();
      intro.hidden=true;intro.inert=true;
    }
  };
  const book=openBook(intro,matchMedia('(prefers-reduced-motion: reduce)').matches,
    ()=>refresh(),()=>opening.turn(),()=>available);
  function tick(now){
    book.update(Math.min(.15,(now-previous)/1000));previous=now;
    frame=requestAnimationFrame(tick);
  }
  book.update(0);frame=requestAnimationFrame(tick);
  window.__openingBook=opening;
  intro.focus({preventScroll:true});
}
