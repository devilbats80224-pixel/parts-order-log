import assert from 'node:assert/strict';
// A device-pixel screenshot downsampled by the compositor and a Canvas
// reference may antialias individual glyph edges differently. Compare many
// complete nonblank patches instead: same average 8-channel tolerance,
// retained ink at actual positions, and >=90% successful patches.
export function verifyHighDPRGuidePatches(tiles,actual,blank,source){
 assert.ok(tiles.length>=8,'High-DPR source must contain at least eight visually structured nonblank patches: '+source);
 let matched=0,pixels=0;
 const isInk=rgb=>rgb.some((v,j)=>Math.abs(v-blank[j])>=24);
 for(const t of tiles){
  let error=0,sourceInk=0,actualInk=0,overlap=0;
  const n=t.width*t.height;
  assert.ok(n>=100&&t.rgb.length===n*3,'Patch must contain full source pixels');
  for(let i=0;i<n;i++){
   const expected=t.rgb.slice(i*3,i*3+3),found=actual.rgb(t.x+i%t.width,t.y+Math.floor(i/t.width));
   const a=isInk(expected),b=isInk(found);
   if(a)sourceInk++;if(b)actualInk++;if(a&&b)overlap++;
   for(let j=0;j<3;j++)error+=Math.abs(expected[j]-found[j]);
  }
  assert.ok(sourceInk>=30,'Patch lacks source image content');
  pixels+=n;
  if(error/(n*3)<=8&&overlap>=sourceInk*.8&&actualInk>=sourceInk*.8&&actualInk<=sourceInk*1.2)matched++;
 }
 assert.ok(matched>=8&&matched/tiles.length>=.9,'Actual high-DPR viewport patch pixels absent/drifted: '+source+' '+matched+'/'+tiles.length+' ('+pixels+' sampled pixels)');
 return {matched,patches:tiles.length,pixels};
}
