// Minimal synthetic in-memory marker structure for API validation; actual
// browser acceptance encodes a real canvas image, never a user attachment.
export function syntheticPartJpeg(pixel=0,width=8,height=8){
 return Buffer.from([
  255,216,255,224,0,4,0,0,
  255,192,0,11,8,height>>8,height&255,width>>8,width&255,1,1,17,0,
  255,218,0,8,1,1,0,0,63,0,pixel,255,217
 ]);
}
