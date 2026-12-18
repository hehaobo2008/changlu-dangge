const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const lerp=(a,b,t)=>a+(b-a)*t;

function cubicBezier(x1,y1,x2,y2){
  const sampleX=t=>((1-3*x2+3*x1)*t+(3*x2-6*x1))*t*t+3*x1*t;
  const sampleDX=t=>(3*(1-3*x2+3*x1)*t+2*(3*x2-6*x1))*t+3*x1;
  const sampleY=t=>((1-3*y2+3*y1)*t+(3*y2-6*y1))*t*t+3*y1*t;
  return x=>{
    const u=clamp(x);
    if(u<=0||u>=1)return u;
    let t=u;
    for(let i=0;i<5;i++){
      const dx=sampleDX(t);
      if(Math.abs(dx)<1e-5)break;
      t=clamp(t-(sampleX(t)-u)/dx);
    }
    return clamp(sampleY(t));
  };
}

export const pageEase=cubicBezier(0.44,0.03,0.30,1.0);
export const coverEase=cubicBezier(0.36,0.02,0.18,1.0);

function drawPoly(ctx,pts){
  ctx.beginPath();
  ctx.moveTo(pts[0][0],pts[0][1]);
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
  ctx.closePath();
}

function projectOntoLine(vx,vy,ax,ay,ux,uy){
  const t=(vx-ax)*ux+(vy-ay)*uy;
  return [ax+t*ux,ay+t*uy];
}

/**
 * Compute corner-first diagonal fold geometry and render a curled paper sheet frame
 * onto a 2D canvas of logical spread size `w x h` plus `bleedY` above & below.
 */
export function renderCurlFrame(ctx,w,h,progress,{
  reverse=false,
  bleedY=Math.round(h*0.11),
  archFactor=0.062,
  singlePage=false,
  tint='#f6eee0',
  backTint='#ece0ca',
  clear=true,
}={}){
  if(clear)ctx.clearRect(0,0,w,h+bleedY*2);
  const u=pageEase(clamp(progress));
  const none='none',empty='polygon(0 0, 0 0, 0 100%, 0 100%)';
  if(u<=0.001){
    return {
      u,lift:0,phase:1,
      outgoingLeftClip:none,outgoingRightClip:none,
      outgoingLeftHidden:false,outgoingRightHidden:false,
      revealLeftClip:'polygon(100% 0, 100% 0, 100% 100%, 100% 100%)',
      singleClip:none,
    };
  }
  if(u>=0.999){
    return {
      u,lift:0,phase:2,
      outgoingLeftClip:empty,outgoingRightClip:empty,
      outgoingLeftHidden:true,outgoingRightHidden:true,
      revealLeftClip:none,
      singleClip:empty,
    };
  }

  const lift=Math.sin(u*Math.PI);
  const arch=lift*h*archFactor;
  const half=w*0.5,y0=bleedY,y1=bleedY+h,ym=bleedY+h*0.5;
  const f=v=>v.toFixed(1);

  ctx.save();
  if(reverse){ctx.translate(w,0);ctx.scale(-1,1);}

  if(singlePage){
    const bx=lerp(w,0,Math.pow(u,0.82));
    const diagLead=w*0.65*Math.sin((1-u)*Math.PI*0.5);
    const tx=bx+diagLead;
    const rollMid=w*0.24;
    const rollW=rollMid*Math.sin(u*Math.PI);
    let p0,p1,peelVerts,singleClip;
    if(tx>w){
      const yR=clamp(h*(tx-w)/Math.max(1e-4,tx-bx),0,h);
      p0=[w,y0+yR];p1=[bx,y1];
      peelVerts=[p0,[w,y1],p1];
      singleClip=reverse
        ?`polygon(0 0, 100% 0, 100% 100%, ${f(w-bx)}px 100%, 0 ${f(yR)}px)`
        :`polygon(0 0, 100% 0, 100% ${f(yR)}px, ${f(bx)}px 100%, 0 100%)`;
    }else{
      p0=[tx,y0];p1=[bx,y1];
      peelVerts=[p0,[w,y0],[w,y1],p1];
      singleClip=reverse
        ?`polygon(${f(w-tx)}px 0, 100% 0, 100% 100%, ${f(w-bx)}px 100%)`
        :`polygon(0 0, ${f(tx)}px 0, ${f(bx)}px 100%, 0 100%)`;
    }
    drawDiagonalFlap(ctx,p0,p1,peelVerts,rollW,rollMid,arch,lift,w,y0,y1,tint,backTint);
    ctx.restore();
    return {
      u,lift,phase:1,
      outgoingLeftClip:none,outgoingRightClip:none,
      outgoingLeftHidden:false,outgoingRightHidden:false,
      revealLeftClip:none,singleClip,
    };
  }

  const rollMid=half*0.30;
  if(u<=0.5){
    // Phase 1: lift from bottom-right corner diagonally toward the spine.
    const s=clamp(u/0.5);
    const bx=lerp(w,half,Math.pow(s,0.82));
    const diagLead=half*0.92*Math.sin((1-s)*Math.PI*0.5);
    const tx=bx+diagLead;
    const rollW=lerp(half*0.04,rollMid,Math.sin(s*Math.PI*0.5));
    let p0,p1,peelVerts,rightClip,leftClip;
    if(tx>w){
      const yR=clamp(h*(tx-w)/Math.max(1e-4,tx-bx),0,h);
      p0=[w,y0+yR];p1=[bx,y1];
      peelVerts=[p0,[w,y1],p1];
      rightClip=`polygon(0 0, 100% 0, 100% ${f(yR)}px, ${f(bx-half)}px 100%, 0 100%)`;
      leftClip=`polygon(0 0, 100% 0, 100% 100%, ${f(w-bx)}px 100%, 0 ${f(yR)}px)`;
    }else{
      p0=[tx,y0];p1=[bx,y1];
      peelVerts=[p0,[w,y0],[w,y1],p1];
      rightClip=`polygon(0 0, ${f(tx-half)}px 0, ${f(bx-half)}px 100%, 0 100%)`;
      leftClip=`polygon(${f(w-tx)}px 0, 100% 0, 100% 100%, ${f(w-bx)}px 100%)`;
    }
    drawDiagonalFlap(ctx,p0,p1,peelVerts,rollW,rollMid,arch,lift,w,y0,y1,tint,backTint);
    ctx.restore();
    return {
      u,lift,phase:1,
      outgoingLeftClip:reverse?leftClip:none,
      outgoingRightClip:reverse?none:rightClip,
      outgoingLeftHidden:false,outgoingRightHidden:false,
      revealLeftClip:'polygon(100% 0, 100% 0, 100% 100%, 100% 100%)',
      singleClip:none,
    };
  }

  // Phase 2: sheet rolls across the left page from spine [half] to outer edge [0].
  const s2=clamp((u-0.5)/0.5);
  const bx=lerp(half,0,Math.pow(s2,0.82));
  const tx=lerp(half,0,Math.pow(s2,1.12));
  const rollW=lerp(rollMid,0,Math.pow(s2,1.05));
  const dTop=Math.min(tx,rollW),dBot=Math.min(bx,rollW);
  const p0=[tx,y0],p1=[bx,y1];
  const r0=[tx-dTop,y0-arch*0.42*(dTop/rollMid)];
  const r1=[bx-dBot,y1+arch*0.42*(dBot/rollMid)];

  // Cast shadow onto outgoing left page ahead of the settling rim.
  const aheadW=12+lift*half*0.24;
  const xTipMin=Math.max(0,Math.min(r0[0],r1[0])-aheadW);
  const xTipMax=Math.max(r0[0],r1[0]);
  if(xTipMax>0.5){
    const tipGrad=ctx.createLinearGradient(xTipMax,ym,xTipMin,ym);
    tipGrad.addColorStop(0,`rgba(22,20,18,${(0.28*lift).toFixed(3)})`);
    tipGrad.addColorStop(0.45,`rgba(22,20,18,${(0.11*lift).toFixed(3)})`);
    tipGrad.addColorStop(1,'rgba(22,20,18,0)');
    ctx.fillStyle=tipGrad;
    drawPoly(ctx,[r0,[Math.max(0,r0[0]-aheadW),y0],[Math.max(0,r1[0]-aheadW),y1],r1]);
    ctx.fill();
  }

  // Cast shadow trailing behind the crease onto the newly revealed right-side left page.
  const trailW=10+lift*half*0.18;
  const trailGrad=ctx.createLinearGradient(bx,ym,Math.min(w,bx+trailW),ym);
  trailGrad.addColorStop(0,`rgba(22,20,18,${(0.24*lift).toFixed(3)})`);
  trailGrad.addColorStop(0.5,`rgba(22,20,18,${(0.09*lift).toFixed(3)})`);
  trailGrad.addColorStop(1,'rgba(22,20,18,0)');
  ctx.fillStyle=trailGrad;
  drawPoly(ctx,[p0,[Math.min(w,tx+trailW),y0],[Math.min(w,bx+trailW),y1],p1]);
  ctx.fill();

  // Center spine groove shading.
  if(lift>0.05){
    const spW=18+lift*16;
    const spGrad=ctx.createLinearGradient(half-spW,ym,half+spW,ym);
    spGrad.addColorStop(0,'rgba(24,20,16,0)');
    spGrad.addColorStop(0.5,`rgba(24,20,16,${(0.24*lift).toFixed(3)})`);
    spGrad.addColorStop(1,'rgba(24,20,16,0)');
    ctx.fillStyle=spGrad;
    ctx.fillRect(half-spW,y0,spW*2,h);
  }

  // Arched paper sheet body.
  const xMin=Math.min(r0[0],r1[0]),xMax=Math.max(p0[0],p1[0]);
  if(xMax-xMin>1.5){
    const midTopX=(r0[0]+p0[0])*0.5,midBotX=(r1[0]+p1[0])*0.5;
    const cyl=ctx.createLinearGradient(xMin,ym,xMax,ym);
    cyl.addColorStop(0,'#d4c5aa');
    cyl.addColorStop(0.14,backTint);
    cyl.addColorStop(0.48,'#fffaf0');
    cyl.addColorStop(0.78,tint);
    cyl.addColorStop(0.94,'#e5d7be');
    cyl.addColorStop(1,'#cbbba0');
    ctx.beginPath();
    ctx.moveTo(p0[0],y0);
    ctx.quadraticCurveTo(midTopX,y0-arch,r0[0],r0[1]);
    ctx.quadraticCurveTo((r0[0]+r1[0])*0.5-lift*half*0.03,ym,r1[0],r1[1]);
    ctx.quadraticCurveTo(midBotX,y1+arch,p1[0],y1);
    ctx.quadraticCurveTo((p0[0]+p1[0])*0.5,ym,p0[0],y0);
    ctx.closePath();
    ctx.fillStyle=cyl;
    ctx.fill();
    ctx.strokeStyle=`rgba(255,250,240,${(0.72*lift+0.15).toFixed(3)})`;
    ctx.lineWidth=1.15;
    ctx.stroke();
    const ribGrad=ctx.createLinearGradient(xMin,ym,xMax,ym);
    ribGrad.addColorStop(0,'rgba(255,250,240,0)');
    ribGrad.addColorStop(0.42,'rgba(255,250,240,0)');
    ribGrad.addColorStop(0.54,`rgba(255,250,240,${(0.55*lift).toFixed(3)})`);
    ribGrad.addColorStop(0.72,'rgba(255,250,240,0)');
    ribGrad.addColorStop(1,'rgba(255,250,240,0)');
    ctx.fillStyle=ribGrad;
    ctx.fill();
  }

  ctx.restore();
  return {
    u,lift,phase:2,
    outgoingLeftClip:reverse?empty:`polygon(0 0, ${f(tx)}px 0, ${f(bx)}px 100%, 0 100%)`,
    outgoingRightClip:reverse?`polygon(${f(half-tx)}px 0, 100% 0, 100% 100%, ${f(half-bx)}px 100%)`:empty,
    outgoingLeftHidden:reverse,outgoingRightHidden:!reverse,
    revealLeftClip:`polygon(${f(tx)}px 0, 100% 0, 100% 100%, ${f(bx)}px 100%)`,
    singleClip:none,
  };
}

function drawDiagonalFlap(ctx,p0,p1,peelVerts,rollW,rollMid,arch,lift,w,y0,y1,tint,backTint){
  const dx=p1[0]-p0[0],dy=p1[1]-p0[1],len=Math.hypot(dx,dy);
  if(len<1)return;
  const ux=dx/len,uy=dy/len;
  // Unit normal pointing away from the peeled corner (up-left over the unpeeled page).
  const nx=-uy,ny=ux;

  // 1. Cast shadow under the lifted crease onto the revealed area behind the page.
  const underW=14+lift*w*0.13;
  const underMid=[p0[0]*0.5+p1[0]*0.5,p0[1]*0.5+p1[1]*0.5];
  const underGrad=ctx.createLinearGradient(
    underMid[0],underMid[1],
    underMid[0]-nx*underW,underMid[1]-ny*underW
  );
  underGrad.addColorStop(0,`rgba(20,18,15,${(0.34*lift).toFixed(3)})`);
  underGrad.addColorStop(0.4,`rgba(20,18,15,${(0.14*lift).toFixed(3)})`);
  underGrad.addColorStop(1,'rgba(20,18,15,0)');
  ctx.fillStyle=underGrad;
  drawPoly(ctx,[p0,[p0[0]-nx*underW,p0[1]-ny*underW],[p1[0]-nx*underW,p1[1]-ny*underW],p1]);
  ctx.fill();

  // Compute curled flap vertices by reflecting peeled vertices across p0-p1, capped at rollW.
  const flapPts=[];
  let maxDist=0;
  for(const [vx,vy] of peelVerts){
    const [fx,fy]=projectOntoLine(vx,vy,p0[0],p0[1],ux,uy);
    const dist=Math.hypot(vx-fx,vy-fy);
    const d=Math.min(dist*0.92,rollW);
    const archRatio=clamp(d/Math.max(1,rollMid));
    const rx=fx+nx*d;
    let ry=fy+ny*d;
    if(vy<=y0+1)ry=Math.max(y0-arch*0.72*archRatio,ry-arch*0.35*archRatio);
    else if(vy>=y1-1)ry=Math.min(y1+arch*0.58*archRatio,Math.max(y0+(y1-y0)*0.22,ry+arch*0.32*archRatio));
    flapPts.push([rx,ry]);
    if(d>maxDist)maxDist=d;
  }
  if(maxDist<1)return;

  const gEndX=underMid[0]+nx*maxDist,gEndY=underMid[1]+ny*maxDist;

  // 2. Soft shadow cast ahead of the lifted flap onto the outgoing page.
  const castW=12+lift*w*0.10;
  const castEnd=[underMid[0]+nx*(maxDist+castW),underMid[1]+ny*(maxDist+castW)];
  const castGrad=ctx.createLinearGradient(underMid[0],underMid[1],castEnd[0],castEnd[1]);
  castGrad.addColorStop(0,`rgba(22,20,18,${(0.24*lift).toFixed(3)})`);
  castGrad.addColorStop(0.55,`rgba(22,20,18,${(0.09*lift).toFixed(3)})`);
  castGrad.addColorStop(1,'rgba(22,20,18,0)');
  ctx.fillStyle=castGrad;
  drawPoly(ctx,[p0,...flapPts.slice(1,-1).map(([x,y])=>[x+nx*castW,y+ny*castW]),p1]);
  ctx.fill();

  // 3. Draw the curled flap with perpendicular cylindrical cotton-paper shading.
  const fGrad=ctx.createLinearGradient(underMid[0],underMid[1],gEndX,gEndY);
  fGrad.addColorStop(0,'#cbbba0');
  fGrad.addColorStop(0.14,'#e5d7be');
  fGrad.addColorStop(0.42,tint);
  fGrad.addColorStop(0.66,'#fffaf0');
  fGrad.addColorStop(0.88,backTint);
  fGrad.addColorStop(1,'#d4c5aa');

  ctx.beginPath();
  ctx.moveTo(p0[0],p0[1]);
  if(flapPts.length===3){
    // Corner-triangle phase: curved triangular leaf.
    const a=flapPts[1];
    ctx.quadraticCurveTo((p0[0]+a[0])*0.5+nx*maxDist*0.14,(p0[1]+a[1])*0.5+ny*maxDist*0.14,a[0],a[1]);
    ctx.quadraticCurveTo((a[0]+p1[0])*0.5+nx*maxDist*0.12,(a[1]+p1[1])*0.5+ny*maxDist*0.12,p1[0],p1[1]);
  }else{
    // Quad phase: arched top edge -> curved outer rim -> arched bottom edge.
    const r0=flapPts[1],r1=flapPts[2];
    const archTop=arch*0.55*clamp(Math.hypot(r0[0]-p0[0],r0[1]-p0[1])/Math.max(1,rollMid));
    const archBot=arch*clamp(Math.hypot(r1[0]-p1[0],r1[1]-p1[1])/Math.max(1,rollMid));
    ctx.quadraticCurveTo((p0[0]+r0[0])*0.5,(p0[1]+r0[1])*0.5-archTop,r0[0],r0[1]);
    ctx.quadraticCurveTo((r0[0]+r1[0])*0.5+nx*maxDist*0.08,(r0[1]+r1[1])*0.5+ny*maxDist*0.08,r1[0],r1[1]);
    ctx.quadraticCurveTo((r1[0]+p1[0])*0.5,(r1[1]+p1[1])*0.5+archBot,p1[0],p1[1]);
  }
  ctx.closePath();
  ctx.fillStyle=fGrad;
  ctx.fill();
  ctx.strokeStyle=`rgba(255,250,240,${(0.74*lift+0.15).toFixed(3)})`;
  ctx.lineWidth=1.15;
  ctx.stroke();

  const specGrad=ctx.createLinearGradient(underMid[0],underMid[1],gEndX,gEndY);
  specGrad.addColorStop(0,'rgba(255,250,240,0)');
  specGrad.addColorStop(0.50,'rgba(255,250,240,0)');
  specGrad.addColorStop(0.64,`rgba(255,250,240,${(0.48*lift).toFixed(3)})`);
  specGrad.addColorStop(0.82,'rgba(255,250,240,0)');
  specGrad.addColorStop(1,'rgba(255,250,240,0)');
  ctx.fillStyle=specGrad;
  ctx.fill();
}

function syncCanvasSize(canvas,w,h,bleedY){
  const dpr=Math.min(devicePixelRatio||1,2);
  const pw=Math.max(1,Math.round(w*dpr)),ph=Math.max(1,Math.round((h+bleedY*2)*dpr));
  if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
  canvas.style.left='0px';
  canvas.style.top=(-bleedY)+'px';
  canvas.style.width=w+'px';
  canvas.style.height=(h+bleedY*2)+'px';
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  return ctx;
}

/**
 * Animate one spread turn in `#codex` using a live outgoing snapshot clipped
 * along the diagonal corner-peel crease + an overhanging curved paper curl canvas.
 */
export function animateSpreadTurn({host,outgoingLeft,outgoingRight,outgoingStack,reverse=false,duration=1050,singlePage=false,reduced=false}){
  if(reduced||duration<=16){
    outgoingStack?.remove();
    return {promise:Promise.resolve(),cancel(){outgoingStack?.remove();}};
  }
  const w=host.clientWidth,h=host.clientHeight;
  if(!w||!h){outgoingStack?.remove();return {promise:Promise.resolve(),cancel(){outgoingStack?.remove();}};}
  const bleedY=Math.round(h*0.11);
  const canvas=document.createElement('canvas');
  canvas.className='curl-canvas';
  canvas.setAttribute('aria-hidden','true');
  host.append(canvas);
  const ctx=syncCanvasSize(canvas,w,h,bleedY);

  let rafId=0,stopped=false,doneResolve=null;
  const finish=()=>{
    if(stopped)return;
    stopped=true;
    cancelAnimationFrame(rafId);
    canvas.remove();
    outgoingStack?.remove();
    doneResolve?.();
  };

  const applyFrame=p=>{
    const state=renderCurlFrame(ctx,w,h,p,{reverse,bleedY,singlePage});
    if(singlePage){
      outgoingStack.style.clipPath=state.singleClip;
    }else{
      if(outgoingLeft){
        outgoingLeft.style.visibility=state.outgoingLeftHidden?'hidden':'visible';
        outgoingLeft.style.clipPath=state.outgoingLeftClip;
      }
      if(outgoingRight){
        outgoingRight.style.visibility=state.outgoingRightHidden?'hidden':'visible';
        outgoingRight.style.clipPath=state.outgoingRightClip;
      }
    }
  };

  // Apply Frame 0 synchronously so there is never an unclipped 1-frame flash.
  applyFrame(0);

  const promise=new Promise(resolve=>{
    doneResolve=resolve;
    const t0=performance.now();
    const frame=now=>{
      if(stopped)return;
      const p=clamp((now-t0)/duration);
      applyFrame(p);
      if(p>=1)finish();
      else rafId=requestAnimationFrame(frame);
    };
    rafId=requestAnimationFrame(frame);
  });

  return {promise,cancel:finish};
}
