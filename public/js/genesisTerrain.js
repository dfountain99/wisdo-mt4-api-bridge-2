/**
 * WISDO Genesis v2 streamed landscape renderer.
 * Only a local neighborhood of meshes exists at once: no 3.2km ground draw
 * and no attempt to build every tree in the region. Terrain and scenery are
 * deterministic, so revisiting an area produces the same view.
 */
import {
 CHUNK_SIZE,WORLD_LIMIT,BIOMES,WAYSTONES,LANDMARKS,
 terrainHeight,biomeColor,biomeAt,worldChunk,chunkKey,valueNoise,
} from './genesisWorldMap.js';
import {genesisGraphicsPreset} from './genesisGraphicsQuality.js?v=11';
import {genesisCreateMicroBump} from './genesisMicroSurface.js';

function tone(hex){return BABYLON.Color3.FromHexString(hex);}
function rng(cx,cz,i,seed=0){
 const n=Math.sin(cx*127.1+cz*311.7+i*79.7+seed*17.3)*43758.5453123;
 return n-Math.floor(n);
}
/** Resolve fixed world locations without shadowing the coordinate arguments. */
export function resolveGenesisLandmark(x,z){
 const waystone=WAYSTONES.find(point=>Math.abs(point.x-x)<1&&Math.abs(point.z-z)<1);
 const entry=waystone||LANDMARKS.find(point=>Math.abs(point.x-x)<1&&Math.abs(point.z-z)<1);
 return entry?{entry,waystone:Boolean(waystone)}:null;
}

/**
 * Babylon.js computes facet normals from (p1 - p2) × (p3 - p2).
 * Triangles must wind so their normals face the sky (+Y), otherwise
 * HemisphericLight shades the entire ground with its dark underside color.
 */
export function genesisTerrainTriangleIndices(subdivisions){
 const indices=[];
 for(let z=0;z<subdivisions;z++)for(let x=0;x<subdivisions;x++){
   const a=z*(subdivisions+1)+x,c=a+subdivisions+1;
   indices.push(a,a+1,c,c,a+1,c+1);
 }
 return indices;
}

/** Per-vertex layered color; stays deterministic at shared chunk edges. */
export function genesisTerrainSurfaceColor(x,z){
 const base=biomeColor(x,z);
 const detail=valueNoise(x/14,z/14,137);
 const broad=valueNoise(x/52,z/52,41);
 const shade=.84+detail*.24+broad*.12;
 const h=terrainHeight(x,z);
 const slope=Math.hypot((terrainHeight(x+2,z)-terrainHeight(x-2,z))/4,
   (terrainHeight(x,z+2)-terrainHeight(x,z-2))/4);
 const alpine=Math.max(0,Math.min(1,(h-30)/22));
 const exposed=Math.max(0,Math.min(1,(slope-.24)/.65));
 const rockMix=Math.max(alpine*.45,exposed*.8);
 const strata=valueNoise(x/7+h/11,z/24,311);
 const rock=[.46+strata*.14,.43+strata*.13,.40+strata*.12];
 const snowMix=Math.max(0,Math.min(1,(h-44)/16))*(1-exposed*.8);
 for(let i=0;i<3;i++){
   base[i]=base[i]*(1-rockMix)+rock[i]*rockMix;
   base[i]=base[i]*(1-snowMix)+[.88,.91,.94][i]*snowMix;
 }
 return base.map((channel,i)=>i===3?channel:
   Math.max(.025,Math.min(1,channel*shade+(i===1?.014:0))));
}

export function createGenesisTerrain(scene,{mobile=false}={}){
 if(!scene||!globalThis.BABYLON)throw Error('Babylon scene required for Genesis terrain.');
 const active=new Map(), special=new Map(),materialCache=new Map();
 let artLibrary=null,photoSurfaces=null;
 const photoMaterials=new Map(),microBumps=new Map();
 function microBump(biomeId){
   if(!microBumps.has(biomeId)){
     const result=genesisCreateMicroBump(scene,biomeId);
     if(result)microBumps.set(biomeId,result);
   }
   return microBumps.get(biomeId)||null;
 }
 function refreshPhotoBumps(){
   for(const [id,m] of photoMaterials){
     m.bumpTexture=graphics.mode==='cinematic'?microBump(id):null;
     m.markAsDirty(BABYLON.Material.TextureDirtyFlag);
   }
 }
 const radius=2;
 let graphics=genesisGraphicsPreset('balanced',mobile);
 const terrainMat=new BABYLON.StandardMaterial('genesis-terrain-vertex-colors',scene);
 terrainMat.diffuseColor=new BABYLON.Color3(1,1,1);
 terrainMat.specularColor=new BABYLON.Color3(.035,.06,.06);
 terrainMat.backFaceCulling=false;
 // An actual surface texture provides fine detail between biome-colored vertices.
 // UVs are world-space, so moving across an 80m chunk boundary never shifts the pattern.
 const groundTex=new BABYLON.DynamicTexture('genesis-ground-grain',{width:128,height:128},scene,false);
 const ctx=groundTex.getContext(),tile=ctx.createImageData(128,128);
 let noise=1799;
 for(let i=0;i<128*128;i++){
   noise=(Math.imul(noise,1664525)+1013904223)|0;
   const grain=((noise>>>17)&31)-15;
   const spot=((noise>>>25)&7)===0?-17:0;
   const shade=Math.max(178,Math.min(255,230+grain+spot));
   tile.data[i*4]=shade+2;
   tile.data[i*4+1]=shade;
   tile.data[i*4+2]=shade-6;
   tile.data[i*4+3]=255;
 }
 ctx.putImageData(tile,0,0);groundTex.update();
 groundTex.wrapU=BABYLON.Texture.WRAP_ADDRESSMODE;
 groundTex.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE;
 terrainMat.diffuseTexture=groundTex;
 function mat(name,hex,{glow=0,alpha=1}={}){
   const key=name+hex+glow+alpha;
   if(materialCache.has(key))return materialCache.get(key);
   const out=new BABYLON.StandardMaterial(name,scene);
   out.diffuseColor=tone(hex);out.specularColor=new BABYLON.Color3(.05,.08,.09);
   if(glow)out.emissiveColor=tone(hex).scale(glow);
   if(alpha<1){out.alpha=alpha;out.backFaceCulling=false;}
   materialCache.set(key,out);return out;
 }
 function groundPhotoMaterial(biomeId){
   const texture=photoSurfaces?.getForBiome(biomeId);
   if(!texture)return terrainMat;
   if(photoMaterials.has(biomeId))return photoMaterials.get(biomeId);
   // Use PBR on capable desktop quality modes; retain the existing mobile path.
   const pbr=!mobile&&graphics.mode==='cinematic'&&typeof BABYLON.PBRMaterial==='function';
   const m=pbr?new BABYLON.PBRMaterial('photo-ground-'+biomeId,scene):
     new BABYLON.StandardMaterial('photo-ground-'+biomeId,scene);
   if(pbr){
     m.albedoColor=new BABYLON.Color3(1,1,1);
     m.albedoTexture=texture;
     m.metallic=0;
     m.roughness=({forest:.94,marsh:.78,titan:.92,neon:.86,crystal:.84,aether:.9})[biomeId]??.9;
   }else{
     m.diffuseColor=new BABYLON.Color3(1,1,1);
     m.diffuseTexture=texture;
     m.specularColor=new BABYLON.Color3(.035,.04,.05);
     m.specularPower=18;
   }
   m.backFaceCulling=false;
   m.bumpTexture=graphics.mode==='cinematic'?microBump(biomeId):null;
   photoMaterials.set(biomeId,m);
   return m;
 }
 const wood=mat('forest-bark','#665343');
 const stone=mat('architect-stone','#71828b');
 const snow=mat('aether-stone','#9eabd9',{glow:.09});
 const metal=mat('neon-metal','#3c627b');
 const lava=mat('titan-molten','#f77b43',{glow:.5});
 const water=mat('marsh-water','#315d60',{alpha:.88});
 // Seamless procedural ripple normals: one shared 128px texture, no reflection render pass.
 const waterRipple=new BABYLON.DynamicTexture('genesis-water-ripples',{width:128,height:128},scene,true);
 const rippleCtx=waterRipple.getContext(),ripplePixels=rippleCtx.createImageData(128,128);
 for(let j=0;j<128;j++)for(let i=0;i<128;i++){
   const u=i/128*Math.PI*2,v=j/128*Math.PI*2;
   const dx=.22*Math.cos(3*u+2*v)+.12*Math.cos(7*u-3*v);
   const dy=.19*Math.cos(3*u+2*v)-.10*Math.cos(7*u-3*v);
   const len=Math.hypot(dx,dy,1),k=(j*128+i)*4;
   ripplePixels.data[k]=Math.round(127.5*(1+dx/len));
   ripplePixels.data[k+1]=Math.round(127.5*(1+dy/len));
   ripplePixels.data[k+2]=Math.round(127.5*(1+1/len));
   ripplePixels.data[k+3]=255;
 }
 rippleCtx.putImageData(ripplePixels,0,0);waterRipple.update();
 waterRipple.gammaSpace=false;
 waterRipple.wrapU=BABYLON.Texture.WRAP_ADDRESSMODE;
 waterRipple.wrapV=BABYLON.Texture.WRAP_ADDRESSMODE;
 waterRipple.uScale=8;waterRipple.vScale=8;
 waterRipple.level=.45;
 water.bumpTexture=waterRipple;
 water.specularColor=new BABYLON.Color3(.45,.52,.55);
 water.specularPower=96;
 const rippleObserver=scene.onBeforeRenderObservable.add(()=>{
   if(graphics.mode==='performance')return;
   const dt=Math.min(.1,scene.getEngine().getDeltaTime()/1000);
   waterRipple.uOffset=(waterRipple.uOffset+dt*.018)%1;
   waterRipple.vOffset=(waterRipple.vOffset+dt*.011)%1;
 });
 // Decorative coastal extension only: all existing playable coordinates,
 // terrain heights, resource IDs and multiplayer rules remain unchanged.
 const coastRoot=new BABYLON.TransformNode('genesis-coastal-horizon',scene);
 const ocean=mat('genesis-ocean','#245d70',{alpha:.96});
 ocean.bumpTexture=waterRipple;
 ocean.specularColor=new BABYLON.Color3(.5,.58,.65);
 ocean.specularPower=96;
 const shoreMat=mat('genesis-coastal-rock','#877d69');
 shoreMat.diffuseTexture=groundTex;
 const perimeter=[];
 const edgeSteps=Math.ceil(WORLD_LIMIT*2/40);
 for(let side=0;side<4;side++)for(let step=0;step<edgeSteps;step++){
   const v=-WORLD_LIMIT+2*WORLD_LIMIT*step/edgeSteps;
   perimeter.push(side===0?[v,-WORLD_LIMIT]:side===1?[WORLD_LIMIT,v]:
     side===2?[-v,WORLD_LIMIT]:[-WORLD_LIMIT,-v]);
 }
 function coastalRing(name,rows,material){
   const positions=[],uvs=[],indices=[],normals=[],n=perimeter.length;
   for(const row of rows)for(const [x,z] of perimeter){
     const scale=1+row.offset/WORLD_LIMIT;
     const xx=x*scale,zz=z*scale;
     positions.push(xx,row.height(x,z),zz);
     uvs.push(xx/18,zz/18);
   }
   for(let row=0;row<rows.length-1;row++)for(let i=0;i<n;i++){
     const a=row*n+i,b=row*n+(i+1)%n;
     indices.push(a,a+n,b,b,a+n,b+n);
   }
   BABYLON.VertexData.ComputeNormals(positions,indices,normals);
   const mesh=new BABYLON.Mesh(name,scene),vd=new BABYLON.VertexData();
   vd.positions=positions;vd.indices=indices;vd.normals=normals;vd.uvs=uvs;
   vd.applyToMesh(mesh);mesh.parent=coastRoot;mesh.material=material;
   mesh.isPickable=false;mesh.receiveShadows=true;mesh.freezeWorldMatrix();
 }
 coastalRing('genesis-coastal-slope',[
   {offset:0,height:(x,z)=>terrainHeight(x,z)},
   {offset:40,height:(x,z)=>Math.max(-1.7,terrainHeight(x,z)*.42)},
   {offset:100,height:()=>-4},
 ],shoreMat);
 coastalRing('genesis-ocean-horizon',[
   {offset:0,height:()=>-2.5},
   {offset:560,height:()=>-2.5},
 ],ocean);
 const glass=mat('neon-glass','#6be9f6',{glow:.55});
 const flowers=mat('glow-flora','#62f6b6',{glow:.38});
 function leafMaterial(biome){
   return mat('foliage-'+biome.id,biome.leaf,{glow:biome.id==='neon'||biome.id==='crystal'?.15:0});
 }
 function addBox(root,name,x,y,z,sx,sy,sz,material,rotation=0){
   const m=BABYLON.MeshBuilder.CreateBox(name,{width:sx,height:sy,depth:sz},scene);
   m.parent=root;m.position.set(x,y,z);m.rotation.y=rotation;m.material=material;m.isPickable=false;return m;
 }
 function addCylinder(root,name,x,y,z,height,diameter,material,{topDiameter=diameter,segments=7}={}){
   const m=BABYLON.MeshBuilder.CreateCylinder(name,{height,diameterBottom:diameter,diameterTop:topDiameter,tessellation:segments},scene);
   m.parent=root;m.position.set(x,y,z);m.material=material;m.isPickable=false;return m;
 }
 function addOrb(root,name,x,y,z,sx,sy,sz,material){
   const mesh=BABYLON.MeshBuilder.CreateSphere(name,{diameter:1,segments:8},scene);
   mesh.parent=root;mesh.position.set(x,y,z);mesh.scaling.set(sx,sy,sz);mesh.material=material;mesh.isPickable=false;return mesh;
 }
 function makeRoot(name,x,z){
   const node=new BABYLON.TransformNode(name,scene);
   node.position.set(x,terrainHeight(x,z),z);return node;
 }
 function matrix(x,y,z,sx,sy,sz,rotation=0){
   return BABYLON.Matrix.Compose(new BABYLON.Vector3(sx,sy,sz),
     BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y,rotation),
     new BABYLON.Vector3(x,y,z)).m;
 }
 function addThin(mesh,matrices){
   if(!matrices.length){mesh.dispose();return;}
   const list=new Float32Array(matrices.length*16);
   for(let i=0;i<matrices.length;i++)list.set(matrices[i],i*16);
   mesh.thinInstanceSetBuffer('matrix',list,16,true);
   mesh.isPickable=false;
   mesh.alwaysSelectAsActiveMesh=true;
   mesh.freezeWorldMatrix();
 }
 function createChunk(cx,cz){
   const key=chunkKey(cx,cz),root=new BABYLON.TransformNode('chunk-'+key,scene);
   const mesh=new BABYLON.Mesh('land-'+key,scene);
   mesh.parent=root;
   const p=[],indices=[],normals=[],colors=[],uvs=[];
   const centerX=(cx+.5)*CHUNK_SIZE,centerZ=(cz+.5)*CHUNK_SIZE;
   const subdivisions=graphics.subdivisions;
   for(let zi=0;zi<=subdivisions;zi++)for(let xi=0;xi<=subdivisions;xi++){
     const worldX=cx*CHUNK_SIZE+xi/subdivisions*CHUNK_SIZE;
     const worldZ=cz*CHUNK_SIZE+zi/subdivisions*CHUNK_SIZE;
     p.push(worldX-centerX,terrainHeight(worldX,worldZ),worldZ-centerZ);
     const color=genesisTerrainSurfaceColor(worldX,worldZ);
     // Photo albedo already contains its own colors: apply a gentle biome tint
     // rather than multiplying it by the old dark flat-ground palette.
     if(photoSurfaces)colors.push(.7+color[0]*.3,.7+color[1]*.3,
       .7+color[2]*.3,1);
     else colors.push(...color);
     uvs.push(worldX/9,worldZ/9);
   }
   // The original index order pointed normals downward, turning the terrain black.
   indices.push(...genesisTerrainTriangleIndices(subdivisions));
   BABYLON.VertexData.ComputeNormals(p,indices,normals);
   const vd=new BABYLON.VertexData();
   vd.positions=p;vd.indices=indices;vd.normals=normals;vd.colors=colors;vd.uvs=uvs;vd.applyToMesh(mesh);
   mesh.position.set(centerX,0,centerZ);
   const biome=biomeAt(centerX,centerZ);
   mesh.material=groundPhotoMaterial(biome.id);
   mesh.isPickable=false;mesh.receiveShadows=true;
   mesh.freezeWorldMatrix();
   // GPU thin-instances: small meshes + a single matrix buffer for every tree.
   const trunks=[],canopies=[],leafTips=[],groundRocks=[],sparkles=[],grasses=[],blossoms=[];
   const count=graphics.trees;
   for(let i=0;i<count;i++){
     const x=cx*CHUNK_SIZE+5+rng(cx,cz,i,33)*(CHUNK_SIZE-10);
     const z=cz*CHUNK_SIZE+5+rng(cx,cz,i,91)*(CHUNK_SIZE-10);
     if(Math.abs(x)>WORLD_LIMIT-5||Math.abs(z)>WORLD_LIMIT-5)continue;
     if(WAYSTONES.some(w=>Math.hypot(w.x-x,w.z-z)<18))continue;
     if(LANDMARKS.some(w=>Math.hypot(w.x-x,w.z-z)<18))continue;
     const y=terrainHeight(x,z),variation=.75+rng(cx,cz,i,12)*.85;
     const style=biomeAt(x,z).id;
     if(['forest','marsh','aether'].includes(style)){
       const slope=Math.hypot((terrainHeight(x+2,z)-terrainHeight(x-2,z))/4,
         (terrainHeight(x,z+2)-terrainHeight(x,z-2))/4);
       if(y>48||slope>.65){
         groundRocks.push(matrix(x,y+.25,z,variation,.7*variation,variation,rng(cx,cz,i,7)*6.28));
         continue;
       }
     }
     // Place genuine textured glTF mesh instances when the CC0 art pack is loaded.
     // Original procedural shapes remain available in case assets fail to load.
     if(artLibrary&&['forest','marsh','aether'].includes(style)){
       const trees=artLibrary.available.filter(name=>name.startsWith('tree'));
       const chosen=trees[Math.floor(rng(cx,cz,i,99)*trees.length)];
       const rotation=rng(cx,cz,i,55)*Math.PI*2;
       const scale=.90+rng(cx,cz,i,12)*.35;
       if(chosen&&artLibrary.place(chosen,root,x,y,z,{scale,rotation})){
         if(artLibrary.has('bush')&&i%2===0){
           const bx=x+3+rng(cx,cz,i,143)*3,bz=z-3+rng(cx,cz,i,177)*3;
           if(Math.abs(bx)<WORLD_LIMIT-4&&Math.abs(bz)<WORLD_LIMIT-4&&
              !WAYSTONES.some(w=>Math.hypot(w.x-bx,w.z-bz)<16)){
             artLibrary.place('bush',root,bx,terrainHeight(bx,bz),bz,
               {scale:.8+rng(cx,cz,i,14)*.6,rotation:rotation*.4});
           }
         }
         continue;
       }
     }
     if(style==='forest'||style==='marsh'||style==='aether'){
       const h=(style==='aether'?6.0:style==='marsh'?3.7:5.2)*variation;
       trunks.push(matrix(x,y+h*.5,z,.55*variation,h,.55*variation,rng(cx,cz,i,4)*6.28));
       // Four overlapping offset crowns create a layered silhouette instead of a sphere-on-stick.
       const spread=(style==='marsh'?2.15:style==='aether'?2.4:2.85)*variation;
       canopies.push(matrix(x,y+h+.6,z,spread*1.65,h*.69,spread*1.55));
       for(let l=0;l<3;l++){
         const angle=l*Math.PI*2/3+rng(cx,cz,i,52)*.9;
         const bx=x+Math.cos(angle)*spread*.46,bz=z+Math.sin(angle)*spread*.46;
         canopies.push(matrix(bx,y+h+.2+rng(cx,cz,i,l+100)*.65,bz,
           spread*1.25,h*.55,spread*1.25));
       }
       leafTips.push(matrix(x,y+h+1.3,z,spread*1.05,h*.40,spread*1.05));
       if(i%3===0)sparkles.push(matrix(x+.8,y+.3,z+.3,.32,.65,.32));
     }else if(style==='neon'){
       const h=3+variation*8;
       trunks.push(matrix(x,y+h*.5,z,.8,h,.8,0));
       sparkles.push(matrix(x,y+h+.4,z,.85,.3,.85));
     }else if(style==='titan'){
       const h=2+variation*5;
       groundRocks.push(matrix(x,y+h*.45,z,1.3*variation,h,1.05*variation,rng(cx,cz,i,7)*6.28));
       if(i%4===0)sparkles.push(matrix(x,y+.5,z,.35,1.5,.35));
     }else{
       const h=2+variation*4;
       sparkles.push(matrix(x,y+h*.5,z,.8,h,.8));
     }
   }
   // Small-scale understory adds visual depth without extra independent draw calls.
   // Decorative objects are deterministic and never participate in resource rewards.
   const groundDetails=graphics.decorations;
   let ecosystemCount=0;
   const ecosystemBudget=graphics.mode==='performance'?0:mobile?3:graphics.mode==='cinematic'?12:6;
   for(let i=0;i<groundDetails;i++){
     const x=cx*CHUNK_SIZE+3+rng(cx,cz,i,180)*(CHUNK_SIZE-6);
     const z=cz*CHUNK_SIZE+3+rng(cx,cz,i,202)*(CHUNK_SIZE-6);
     if(Math.abs(x)>WORLD_LIMIT-4||Math.abs(z)>WORLD_LIMIT-4)continue;
     if(WAYSTONES.some(w=>Math.hypot(w.x-x,w.z-z)<16))continue;
     if(LANDMARKS.some(w=>Math.hypot(w.x-x,w.z-z)<14))continue;
     const y=terrainHeight(x,z),style=biomeAt(x,z).id;
     const height=.18+rng(cx,cz,i,214)*.65;
     if((style==='titan'||style==='aether')&&artLibrary&&ecosystemCount<Math.min(3,ecosystemBudget)&&i%29===0){
       const kind=i%2===0?'cliff':'ore_vein';
       if(artLibrary.place(kind,root,x,y,z,{scale:.85+rng(cx,cz,i,254)*.7,
          rotation:rng(cx,cz,i,255)*Math.PI*2})){ecosystemCount++;continue;}
     }
     if(['forest','marsh','aether'].includes(style)){
       if(y>48||Math.hypot((terrainHeight(x+2,z)-terrainHeight(x-2,z))/4,
         (terrainHeight(x,z+2)-terrainHeight(x,z-2))/4)>.65)continue;
       if(style==='forest'&&artLibrary&&ecosystemCount<ecosystemBudget&&i%11===0){
         const keys=['fern','moss_rock','roots','fallen_log','mushrooms','wildflowers'];
         const kind=keys[Math.floor(rng(cx,cz,i,251)*keys.length)];
         if(artLibrary.place(kind,root,x,y,z,{scale:.7+rng(cx,cz,i,252)*.65,
             rotation:rng(cx,cz,i,253)*Math.PI*2})){
           ecosystemCount++;
           continue;
         }
       }
       for(let blade=0;blade<2;blade++){
         grasses.push(matrix(x+(blade?-.18:.18),y+height*.48,z+(blade?.1:-.1),
           .13,height,.13,rng(cx,cz,i,231+blade)*Math.PI*2));
       }
       if(i%17===0)blossoms.push(matrix(x,y+height+.1,z,.30,.30,.30));
       if(i%7===0)groundRocks.push(matrix(x,y+.18,z,.55,.36,.7,rng(cx,cz,i,240)*6.28));
     }else if(style==='crystal'||style==='neon'){
       if(i%3===0)sparkles.push(matrix(x,y+.5,z,.24,1,.24));
     }else if(style==='titan'&&i%4===0){
       groundRocks.push(matrix(x,y+.32,z,1,.65,1.1));
     }
   }
   if(trunks.length){
     const m=BABYLON.MeshBuilder.CreateCylinder('trunks-'+key,
       {height:1,diameterTop:.67,diameterBottom:1,tessellation:7},scene);
     m.parent=root;m.material=biome.id==='neon'?metal:wood;
     addThin(m,trunks);
   }
   if(canopies.length){
     const m=BABYLON.MeshBuilder.CreateSphere('leaf-clusters-'+key,{diameter:1,segments:8},scene);
     m.parent=root;m.material=leafMaterial(biome);addThin(m,canopies);
   }
   if(leafTips.length){
     const m=BABYLON.MeshBuilder.CreateSphere('upper-foliage-'+key,{diameter:1,segments:7},scene);
     m.parent=root;
     m.material=mat('leaf-highlights-'+biome.id,biome.accent);
     addThin(m,leafTips);
   }
   if(grasses.length){
     // Shared curved leaf ribbons, instanced using the existing chunk budget.
     const m=new BABYLON.Mesh('ground-cover-'+key,scene);
     const positions=[],indices=[],normals=[],uvs=[];
     for(let blade=0;blade<5;blade++){
       const angle=blade*2.399963,dx=Math.cos(angle),dz=Math.sin(angle);
       const sideX=-dz,sideZ=dx,base=positions.length/3;
       for(let j=0;j<=4;j++){
         const t=j/4,width=.19*(1-t)+.012;
         const bend=.65*t*t;
         for(const side of [-1,1]){
           positions.push(dx*bend+sideX*width*side,t-.5,dz*bend+sideZ*width*side);
           uvs.push((side+1)/2,t);
         }
         if(j<4){const a=base+j*2;indices.push(a,a+2,a+1,a+1,a+2,a+3);}
       }
     }
     BABYLON.VertexData.ComputeNormals(positions,indices,normals);
     const vd=new BABYLON.VertexData();
     vd.positions=positions;vd.indices=indices;vd.normals=normals;vd.uvs=uvs;vd.applyToMesh(m);
     m.parent=root;
     m.material=mat('ground-cover-'+biome.id,({
       forest:'#54a36a',marsh:'#65aa83',aether:'#91a6da',
       neon:'#59aabd',titan:'#b98a65',crystal:'#5db9ab'
     })[biome.id]||'#55a675');
     m.material.backFaceCulling=false;
     addThin(m,grasses);
   }
   if(blossoms.length){
     const m=BABYLON.MeshBuilder.CreateSphere('wildflowers-'+key,{diameter:1,segments:6},scene);
     m.parent=root;m.material=flowers;addThin(m,blossoms);
   }
   if(groundRocks.length){
     const m=BABYLON.MeshBuilder.CreateIcoSphere('rocks-'+key,{radius:.65,subdivisions:2,flat:false},scene);
     const positions=m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
     const normals=[];
     for(let i=0;i<positions.length;i+=3){
       const x=positions[i],y=positions[i+1],z=positions[i+2];
       const variation=.78+.44*valueNoise(x*5+y*3,z*5+y*2,719);
       positions[i]=x*variation;
       positions[i+1]=y*variation*.86;
       positions[i+2]=z*variation;
     }
     BABYLON.VertexData.ComputeNormals(positions,m.getIndices(),normals);
     m.setVerticesData(BABYLON.VertexBuffer.PositionKind,positions);
     m.setVerticesData(BABYLON.VertexBuffer.NormalKind,normals);
     m.refreshBoundingInfo();
     m.parent=root;m.material=stone;addThin(m,groundRocks);
   }
   if(sparkles.length){
     const m=BABYLON.MeshBuilder.CreateCylinder('light-structures-'+key,
       {height:1,diameterTop:0,diameterBottom:.95,tessellation:5},scene);
     m.parent=root;m.material=biome.id==='titan'?lava:biome.id==='neon'?glass:flowers;
     addThin(m,sparkles);
   }
   if(biome.id==='marsh'&&terrainHeight(centerX,centerZ)<2.5){
     const pool=BABYLON.MeshBuilder.CreateGround('wetland-pool-'+key,
       {width:CHUNK_SIZE,height:CHUNK_SIZE,subdivisions:1},scene);
     pool.parent=root;pool.position.set(centerX,.65,centerZ);pool.material=water;pool.isPickable=false;
   }
   active.set(key,root);
 }
 function landmark(x,z){
   const resolved=resolveGenesisLandmark(x,z);
   if(!resolved)return;
   const {entry,waystone}=resolved;
   const w=waystone?entry:null;
   const root=makeRoot((waystone?'waystone:':'landmark:')+entry.id,x,z);
   if(w){
     const label=w.biome,accent=mat('portal-'+label,BIOMES[label].accent,{glow:.6});
     addCylinder(root,'platform',0,.2,0,.32,9,stone,{segments:12});
     addCylinder(root,'obelisk-left',-3,3.8,0,7.6,.9,stone);
     addCylinder(root,'obelisk-right',3,3.8,0,7.6,.9,stone);
     addBox(root,'arch',0,7.3,0,7,.8,1.1,stone);
     addOrb(root,'waystone-orb',0,5.4,0,1.6,1.6,1.6,accent);
     for(const side of [-1,1])addOrb(root,'signal',side*3,7.8,0,.5,.5,.5,accent);
   }else if(entry?.kind==='tower'){
     for(let i=0;i<6;i++){
       const h=22+i*11;
       addBox(root,'neon-building',Math.sin(i*3)*20,h*.5,Math.cos(i*4)*18,8+i,h,9,metal);
       addBox(root,'neon-accent',Math.sin(i*3)*20,h,Math.cos(i*4)*18,9+i,.7,10,glass);
     }
   }else if(entry?.kind==='fortress'){
     for(const side of [-1,1]){
       addCylinder(root,'titan-watchtower',side*22,12,0,24,7,stone);
       addOrb(root,'molten-signal',side*22,24,0,4,4,4,lava);
     }
     addBox(root,'titan-gate',0,10,0,36,18,6,stone);
     addBox(root,'gate-core',0,11,4,8,12,1,lava);
   }else if(entry?.kind==='islands'){
     for(let i=0;i<6;i++){
       const bx=Math.sin(i*2.45)*21,bz=Math.cos(i*2.12)*19,alt=12+i*4.5;
       addCylinder(root,'floating-island',bx,alt,bz,5,11,snow,{topDiameter:14});
       addCylinder(root,'sky-column',bx,alt+6,bz,9,2,snow);
       addOrb(root,'sky-light',bx,alt+10,bz,2.4,2.4,2.4,glass);
     }
   }else if(entry?.kind==='waterfall'){
     if(!artLibrary?.place('waterfall_rocks',root,0,0,0,{scale:5}))
       addBox(root,'waterfall-cliff',0,12,0,32,25,16,stone);
     const cascade=mat('fall-water','#4dc7ea',{glow:.3,alpha:.7});
     addBox(root,'cascade',0,12,8.8,12,24,.5,cascade);
     addCylinder(root,'pond',0,.1,12,.35,35,water,{segments:22});
   }else if(entry?.kind==='cavern'){
     for(const side of [-1,1]){
       addCylinder(root,'crystal-door',side*6,7,0,14,3,stone);
       addOrb(root,'cavern-light',side*6,15,0,3,3,3,glass);
     }
     if(!artLibrary?.place('cave_arch',root,0,0,0,{scale:3.2}))
       addBox(root,'cave-entrance',0,6,0,15,12,2,stone);
     addBox(root,'cave-darkness',0,4.5,-2.8,8,8,.3,mat('cave-mouth','#0b1427'));
   }else {
     for(let i=0;i<7;i++){
       const angle=i*Math.PI*2/7;
       addCylinder(root,'ancient-pillar',Math.sin(angle)*11,4,Math.cos(angle)*11,
         8,1.8,stone);
     }
     addCylinder(root,'ancient-altar',0,1,0,2.1,8,stone,{segments:10});
     addOrb(root,'relic',0,3.1,0,3,3,3,flowers);
   }
   root.setEnabled(false);
   special.set((waystone?'waystone:':'landmark:')+entry.id,root);
 }
 for(const entry of WAYSTONES)landmark(entry.x,entry.z);
 for(const entry of LANDMARKS)landmark(entry.x,entry.z);
 let previousCell=null;
 function setPhotoSurfaces(library){
   if(!library?.available?.length)return false;
   if(photoSurfaces===library)return true;
   for(const m of photoMaterials.values())m.dispose(false,false);
   photoMaterials.clear();
   photoSurfaces=library;
   const rock=library.get('rock')||library.get('dry');
   if(rock){
     stone.diffuseTexture=rock;
     stone.diffuseColor=new BABYLON.Color3(.86,.88,.90);
   }
   // The photo tint is vertex-dependent: regenerate only nearby visual chunks.
   for(const root of active.values())root.dispose(false,false);
   active.clear();previousCell=null;
   return true;
 }
 function setQuality(mode){
   const next=genesisGraphicsPreset(mode,mobile);
   if(graphics.mode===next.mode)return graphics;
   graphics=next;
   for(const root of active.values())root.dispose(false,false);
   active.clear();previousCell=null;
   for(const m of photoMaterials.values())m.dispose(false,false);
   photoMaterials.clear();
   return graphics;
 }
 function setArtLibrary(library){
   if(!library||!library.available?.some(name=>name.startsWith('tree')))return false;
   if(artLibrary===library)return true;
   artLibrary=library;
   // Landmarks were built before async art arrived; refresh their render roots.
   for(const root of special.values())root.dispose(false,false);
   special.clear();
   for(const entry of WAYSTONES)landmark(entry.x,entry.z);
   for(const entry of LANDMARKS)landmark(entry.x,entry.z);
   // Recreate only the local scenery chunks; gameplay objects/save data live elsewhere.
   for(const root of active.values())root.dispose(false,false);
   active.clear();
   previousCell=null;
   return true;
 }
 function update(x,z,{force=false}={}){
   const cell=worldChunk(x,z),key=chunkKey(cell.cx,cell.cz);
   if(!force&&previousCell===key)return false;
   previousCell=key;
   const keep=new Set();
   const needed=[];
   for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++){
     const cx=cell.cx+dx,cz=cell.cz+dz,k=chunkKey(cx,cz);
     const mx=(cx+.5)*CHUNK_SIZE,mz=(cz+.5)*CHUNK_SIZE;
     if(Math.abs(mx)>WORLD_LIMIT||Math.abs(mz)>WORLD_LIMIT)continue;
     keep.add(k);
     if(!active.has(k))needed.push({cx,cz,k,dist:dx*dx+dz*dz});
   }
   for(const [k,root] of active)if(!keep.has(k)){
     root.dispose(false,false);active.delete(k);
   }
   needed.sort((a,b)=>a.dist-b.dist);
   for(const {cx,cz} of needed)createChunk(cx,cz);
   for(const root of special.values()){
     const d=Math.hypot(root.position.x-x,root.position.z-z);
     root.setEnabled(d<245);
   }
   return true;
 }
 function dispose(){
   for(const root of active.values())root.dispose(false,false);
   for(const root of special.values())root.dispose(false,false);
   active.clear();special.clear();
   for(const m of photoMaterials.values())m.dispose(false,false);
   photoMaterials.clear();
   for(const texture of microBumps.values())texture.dispose();
   microBumps.clear();
   coastRoot.dispose(false,false);
   scene.onBeforeRenderObservable.remove(rippleObserver);
   waterRipple.dispose();
   terrainMat.dispose();groundTex.dispose();
   for(const m of materialCache.values())m.dispose(false,false);
   artLibrary?.dispose();photoSurfaces?.dispose();
 }
 return {update,setArtLibrary,setPhotoSurfaces,setQuality,dispose,
   activeChunkCount:()=>active.size,terrainHeight,biomeAt};
}
