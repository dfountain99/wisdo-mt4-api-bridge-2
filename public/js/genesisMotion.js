// Frame-rate independent local movement. Server remains authoritative for X/Z.
export function genesisMotion(state,{x=0,z=0,speed=5,dt=0,jump=false,ground=0}){
 const t=Math.max(0,Math.min(.06,dt)),mag=Math.hypot(x,z),scale=mag>1?1/mag:1;
 const blend=1-Math.exp(-(mag>.04?14:22)*t);
 const vx=state.vx+(x*scale*speed-state.vx)*blend;
 const vz=state.vz+(z*scale*speed-state.vz)*blend;
 let height=state.height||0,vy=state.vy||0;
 if(jump&&height<=.001&&vy<=0)vy=5.2;
 if(height>0||vy>0){vy-=16*t;height=Math.max(0,height+vy*t);if(height===0)vy=0;}
 return {vx,vz,height,vy,dx:vx*t,dz:vz*t,y:ground+height};
}
export function genesisTurn(current,target,dt){const delta=Math.atan2(Math.sin(target-current),Math.cos(target-current));return current+delta*(1-Math.exp(-18*Math.max(0,dt)));}
