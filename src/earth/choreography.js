// Launch (metres) -> Direct zenith starry sky handoff -> Smooth tilt-down onto 3D Lunar Station & Earth.
export const DURATION=20.0,SWITCH_TIME=9.4,RADIUS=6371;
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export const smooth=(a,b,t)=>{const u=clamp((t-a)/(b-a));return u*u*u*(10+u*(-15+6*u));};
export function flightPose(t){
 const s=Math.max(0,t-1.65),c=Math.max(0,t-2);
 const rocket=7+.9*s*s+s**4+1.3*Math.max(0,s-2)**5;
 const camera=19+.50*c*c+.30*c*c*c;
 const range=120-13*smooth(0,1.6,t)+33*smooth(2.8,7,t);
 return {rocket,camera,range,pitch:Math.atan2(rocket+30-camera,range),fade:1-smooth(8.6,9.2,t)};
}
export function lunarTiltProgress(t){
 return smooth(SWITCH_TIME,18.4,t);
}
