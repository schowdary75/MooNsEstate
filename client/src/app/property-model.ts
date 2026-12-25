import * as T from "three"
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js"

export type Unit3D={id:string;block:string;floor:string;level:number;kind:string;unitNumber:string;unitType?:string;bedrooms?:number;status:string;modelUrl?:string}
type Part={x:number;y:number;z:number;w:number;h:number;d:number;color:string;unit?:Unit3D}
export function buildProperty(units:Unit3D[],selected:Unit3D,interior:boolean,visible:Set<string>,cut:boolean){
 const group=new T.Group()
 const parts:Part[]=[]
 const box=(x:number,y:number,z:number,w:number,h:number,d:number,color:string,unit?:Unit3D)=>parts.push({x,y,z,w,h,d,color,unit})
 const oak="#be895c",white="#fffaf1",ink="#374747",glass="#91b9c5",sage="#497b6c"
 const color:Record<string,string>={Available:"#37c698",Reserved:"#7287ef",Booked:"#ffb446",Sold:"#e26979",Hold:"#aa87e4",Blocked:"#6b7280"}
 function soft(x:number,y:number,z:number,w:number,h:number,d:number,c:string,r=.07){
 const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,2,r),new T.MeshStandardMaterial({color:c}))
 mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh)
 }
 function plant(x:number,z:number,s=1){
 const pot=new T.Mesh(new T.CylinderGeometry(.22*s,.14*s,.38*s,18),new T.MeshStandardMaterial({color:"#d0956c"}))
 pot.position.set(x,.19*s,z);pot.castShadow=true;group.add(pot)
 for(let i=0;i<8;i++){
 const leaf=new T.Mesh(new T.SphereGeometry(1,10,7),new T.MeshStandardMaterial({color:["#457f4c","#2f664f","#7ca555"][i%3]}))
 leaf.scale.set(.09*s,.34*s,.07*s);leaf.position.set(x+Math.sin(i*2.4)*s*.14,(.58+.07*(i%3))*s,z+Math.cos(i*2.4)*s*.14)
 leaf.rotation.set(Math.cos(i*2.4)*.8,0,-Math.sin(i*2.4)*.8);leaf.castShadow=true;group.add(leaf)
 }
 }
 const commercial=/commercial|office|shop/i.test(selected.unitType+" "+selected.kind)
 if(interior&&!/plot/i.test(selected.kind+" "+selected.unitType)){
 const bedrooms=commercial?0:Math.min(5,selected.bedrooms??Number(selected.unitType?.match(/\d+/)?.[0]||2))
 const n=Math.max(2,bedrooms), width=3.65*n, left=-width/2,right=width/2
 box(0,-.18,0,width+.24,.32,8.24,"#cebca7")
 const plank=["#d8b594","#dbbb99","#e4c7a7","#dfbf9b","#dcb999"]
 for(let j=0;j<40;j++)for(let i=0;i<n;i++)box(left+(i+.5)*3.65,0,-3.9+j*.2,3.643,.04,.194,plank[(i*17+j*7)%5])
 const wall=(x:number,z:number,w:number,d:number,h=1.32,c=white)=>{box(x,h/2,z,w,h,d,c);box(x,h+.02,z,w+.015,.05,d+.015,"#faf8ec")}
 wall(0,-4,width+.18,.16,1.8);wall(left,0,.16,8,1.55);wall(right,0,.16,8,.7);wall(0,4,width+.18,.16,.4)
 for(let i=0;i<n;i++){
 const x=left+i*3.65
 if(i)wall(x,-2.15,.14,3.7)
 wall(x+1.23,-.29,2.46,.14,1.15)
 box(x+2.85,1.04,-3.907,1.05,1.28,.05,glass)
 for(const dx of [2.33,2.85,3.37])box(x+dx,1.04,-3.86,.045,1.32,.05,white)
 if(i<bedrooms){
 box(x+1.32,.62,-3.79,2.1,1.2,.15,i%2?oak:sage)
 box(x+1.34,.06,-2.06,2.58,.035,2.55,"#ecdec7")
 soft(x+1.34,.28,-2.54,1.85,.43,2.32,oak)
 soft(x+1.34,.57,-2.53,1.88,.32,2.3,white,.11)
 soft(x+1.34,.75,-2.15,1.9,.12,1.55,i%2?"#aa8067":"#8ca99b")
 soft(x+1.34,.83,-2.66,1.9,.08,.26,"#e1d8c4")
 for(const dx of [.91,1.76])soft(x+dx,.79,-3.31,.73,.19,.44,white)
 box(x+2.62,.29,-3.31,.54,.52,.57,oak);soft(x+2.62,.74,-3.31,.31,.35,.31,"#ffe1aa",.15)
 box(x+3.28,.6,-2.16,.5,1.2,1.65,"#d2a881")
 }else{
 box(x+1.55,.39,-3,2.15,.12,.82,oak)
 for(const dx of [.62,2.45])box(x+dx,.2,-3,.09,.4,.73,ink)
 box(x+1.5,.79,-3.1,.96,.62,.075,ink)
 soft(x+1.55,.31,-2,.66,.5,.6,sage);soft(x+1.55,.7,-1.7,.64,.78,.1,sage);plant(x+3,-3.45)
 }
 }
 // Open living and dining space, with a lowered front wall for the cutaway.
 box(left+2,.045,2.14,3.4,.045,2.75,"#f0e6d7")
 soft(left+1.8,.34,.77,2.98,.62,.95,commercial?"#476780":sage,.13)
 soft(left+1.8,.78,.35,3,.75,.25,commercial?"#476780":sage,.1)
 for(const dx of [.92,1.8,2.68])soft(left+dx,.69,.87,.84,.18,.78,commercial?"#7c98b1":"#91b3a2")
 soft(left+.82,.4,1.6,1,.54,1.23,commercial?"#7c98b1":"#91b3a2")
 soft(left+2.28,.43,2.18,1.36,.14,.75,oak,.07);box(left+2.28,.21,2.18,1,.4,.46,ink)
 box(left+2,.34,3.65,2.45,.54,.46,oak);box(left+2,.96,3.67,1.75,.91,.09,"#263640")
 const x=right-1.9
 box(x,.78,1.93,1.33,.13,1.91,oak);box(x,.37,1.93,.52,.74,.9,"#795d46")
 for(const side of [-1,1])for(const z of [1.46,2.4]){
 soft(x+side*.96,.44,z,.5,.13,.54,"#a67c58");box(x+side*1.19,.69,z,.08,.62,.51,"#805e49")
 for(const offset of [-1,1])box(x+side*.96,.23,z+offset*.19,.31,.4,.045,ink)
 }
 box(right-1.5,.44,3.53,2.65,.88,.66,"#c4a382");box(right-1.5,.91,3.53,2.73,.09,.73,white);box(right-1.24,.97,3.53,.71,.025,.44,ink)
 plant(left+.41,3.48);plant(right-.48,.32,1.27)
 if(n>2){plant(0,2,1.25);wall(0,1.1,.13,2.7,.86,oak)}
 }else{
 const blocks=[...new Set(units.map(u=>u.block))]
 let start=0
 for(const block of blocks){
 const list=units.filter(u=>u.block===block)
 const levels=[...new Set(list.map(u=>u.level))].sort((a,b)=>a-b)
 const ground=/plot|villa/i.test(list[0].kind+" "+list[0].unitType)
 const columns=ground?Math.ceil(Math.sqrt(list.length)):Math.max(...levels.map(l=>list.filter(u=>u.level===l).length))
 const width=columns*2.45,depth=ground?Math.ceil(list.length/columns)*3.2:3.8
 box(start+width/2,-.21,0,width+2,.4,depth+2,"#d1dbd3")
 const limit=cut&&selected.block===block?selected.level:Infinity
 for(const [idx,level] of levels.entries()){
 if(level>limit)continue
 const floor=list.filter(u=>u.level===level).sort((a,b)=>a.unitNumber.localeCompare(b.unitNumber,"en",{numeric:true}))
 const y=idx*1.52
 if(!ground)box(start+width/2,y,0,width+.26,.14,3.45,"#f4f2ea")
 for(const [j,u] of floor.entries()){
 const x=start+1.23+(j%columns)*2.45,z=ground?(Math.floor(j/columns)+.5)*3.2-depth/2:0
 const plot=/plot/i.test(u.kind+" "+u.unitType),enabled=visible.has(u.id)
 const c=!enabled?"#d3dce2":color[u.status]||"#97a3b1"
 const unit=enabled?u:undefined
 const w=ground?2.14:2.36,h=plot?.18:1.36,d=ground?2.72:3.04
 box(x,y+h/2+.08,z,w,h,d,c,unit)
 if(!plot){
 for(const side of [-1,1]){
 box(x,y+.78,z+side*(d/2+.01),1.73,.72,.06,enabled?"#435d72":"#b8c1c6",unit)
 for(const offset of [-.48,.48])box(x+offset,y+.78,z+side*(d/2+.05),.045,.74,.04,white,unit)
 box(x,y+.37,z+side*(d/2+.09),1.86,.07,.28,white,unit)
 box(x,y+.55,z+side*(d/2+.2),1.83,.08,.05,c,unit)
 }
 if(ground)box(x,y+1.48,z,w+.1,.13,d+.15,"#f9f6ee",unit)
 }
 if(u.id===selected.id){
 const accent="#fef9ab"
 for(const side of [-1,1]){
 box(x,y+h+.11,z+side*d/2,w,.08,.1,accent,u)
 box(x+side*w/2,y+h+.11,z,.1,.08,d,accent,u)
 for(const edge of [-1,1])box(x+edge*w/2,y+h/2+.08,z+side*d/2,.09,h,.1,accent,u)
 }
 }
 }
 }
 start+=width+3.6
 }
 }
 const mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({roughness:.86}),parts.length)
 const matrix=new T.Matrix4()
 parts.forEach((p,i)=>{mesh.setMatrixAt(i,matrix.makeScale(p.w,p.h,p.d).setPosition(p.x,p.y,p.z));mesh.setColorAt(i,new T.Color(p.color))})
 mesh.castShadow=mesh.receiveShadow=true;group.add(mesh)
 return {group,mesh,parts}
}
