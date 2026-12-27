/** Repack the frames actually referenced by models, not the transparent
 * padding or the unused animation strips of a whole resource atlas. */
export type Frame = [number,number,number,number]
export interface FrameSource {
  rawUvMap: Record<string,Frame>
}

export function layoutAtlas(sources:FrameSource[]) {
  const frames = sources.flatMap(({rawUvMap}, source) => Object.entries(rawUvMap).map(([id, [u,v,u1,v1]]) => ({
    id, source, u, v, width:u1-u, height:v1-v, x:0, y:0,
  })))
  frames.sort((a,b)=>b.height - a.height || b.width - a.width)
  let area = 0, largest = 16
  for (const frame of frames) {
    const {width, height, u, v} = frame
    if (![width,height,u,v].every(Number.isSafeInteger) || width<=0 || height<=0 || u<0 || v<0) throw new Error('Invalid texture frame')
    area += width*height
    largest = Math.max(largest,width,height)
  }
  for (let size=16; size<=16384; size*=2) {
    if (size<largest || size*size<area) continue
    let x=0, y=0, row=0
    for (const f of frames) {
      if (x+f.width>size) { x=0; y+=row; row=0 }
      f.x=x; f.y=y
      row=Math.max(row,f.height)
      x+=f.width
    }
    if (y+row<=size) return {size,frames}
  }
  throw new Error('Texture atlas exceeds renderer limit')
}
