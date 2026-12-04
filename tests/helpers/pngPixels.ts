// Small independent decoder for RGB8/RGBA8 PNG fixtures: compares pixels after
// lossless delivery compression without depending on Pillow's encoder/decoder.
import { inflateSync } from "node:zlib";
export function pngPixels(bytes: Buffer): Buffer {
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  const depth=bytes[24],kind=bytes[25],interlace=bytes[28];
  if(depth!==8 || ![2,6].includes(kind!) || interlace!==0) throw new Error("Expected non-interlaced RGB8/RGBA8 PNG");
  const channels=kind===2?3:4,stride=width*channels,chunks:Buffer[]=[];
  for(let off=8;off<bytes.length;){const size=bytes.readUInt32BE(off);if(bytes.toString('ascii',off+4,off+8)==='IDAT')chunks.push(bytes.subarray(off+8,off+8+size));off+=size+12;}
  const raw=inflateSync(Buffer.concat(chunks)),out=Buffer.alloc(height*stride);
  const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)]!;
    for(let x=0;x<stride;x++){
      const i=y*stride+x,a=x>=channels?out[i-channels]!:0,b=y>0?out[i-stride]!:0,c=y>0&&x>=channels?out[i-stride-channels]!:0;
      const prediction=filter===0?0:filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):filter===4?paeth(a,b,c):NaN;
      if(!Number.isFinite(prediction))throw new Error("Invalid PNG filter");
      out[i]=(raw[y*(stride+1)+1+x]!+prediction)&255;
    }
  }
  return Buffer.concat([bytes.subarray(16,29),out]);
}
