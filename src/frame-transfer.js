// Private worker-to-host encoding. The public frame always includes RGBA.
// Only omit it if every pixel, including alpha, can be reproduced exactly.
// This preserves custom DAC maps, non-opaque blank margins and partial VBE
// updates. The host never infers a palette from the rendered colors.
function lookup(palette) {
  const words=new Uint32Array(256), bytes=new Uint8Array(words.buffer);
  for (let i=0,p=0;i<768;i+=3,p+=4) {
    bytes[p]=palette[i];
    bytes[p+1]=palette[i+1];
    bytes[p+2]=palette[i+2];
    bytes[p+3]=255;
  }
  return words;
}

export function compactFrame(frame) {
  const {indices,palette,rgba}=frame;
  if (!indices || palette?.length!==768 || rgba?.length!==indices.length*4 || rgba.byteOffset%4)
    return frame;
  const colors=lookup(palette);
  const pixels=new Uint32Array(rgba.buffer,rgba.byteOffset,indices.length);
  for (let i=0;i<indices.length;i++)
    if (colors[indices[i]]!==pixels[i]) return frame;
  const {rgba:unused,...packed}=frame;
  return packed;
}

export function expandFrame(frame) {
  if (frame.rgba || !frame.indices) return frame;
  const {indices,palette}=frame;
  const colors=lookup(palette);
  // Match the serialization type on both the process and worker-thread paths.
  const rgba=Buffer.isBuffer(indices) ? Buffer.alloc(indices.length*4) : new Uint8Array(indices.length*4);
  const pixels=new Uint32Array(rgba.buffer,rgba.byteOffset,indices.length);
  for (let i=0;i<indices.length;i++) pixels[i]=colors[indices[i]];
  return {...frame,rgba};
}
