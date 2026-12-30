// v86 0.5.530 IDE buffer. Keep the immutable starting bytes and copy only
// sectors written by this caller. The clean checkpoint only stores geometry.
export class DiskOverlay {
  constructor(bytes) {
    this.base=bytes;
    this.byteLength=bytes.length;
    this.dirty=new Map();
  }
  validate(offset,size){
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset<0 || size<0 ||
        offset+size>this.byteLength || (offset|size)&511) throw Error('Invalid IDE transfer');
  }
  get_from_cache(offset,size){
    this.validate(offset,size);
    const result=this.base.subarray(offset,offset+size);
    if (!this.dirty.size) return result;
    let copy;
    for (let i=0;i<size;i+=512) {
      const sector=this.dirty.get(offset+i);
      if (sector) (copy??=Buffer.from(result)).set(sector,i);
    }
    return copy??result;
  }
  get(offset,size,done){done(this.get_from_cache(offset,size));}
  get_and_cache(offset,size,done){this.get(offset,size,done);}
  set(offset,data,done){
    this.validate(offset,data.length);
    for(let i=0;i<data.length;i+=512) this.dirty.set(offset+i,Uint8Array.from(data.subarray(i,i+512)));
    done();
  }
  get_state(){
    if(this.dirty.size) throw Error('Cannot freeze dirty disks');
    return [this.byteLength];
  }
  set_state(state){
    if(state.length!==1 || state[0]!==this.byteLength || this.dirty.size) throw Error('Unexpected IDE snapshot');
  }
  apply(){
    for(const [offset,bytes] of this.dirty) this.base.set(bytes,offset);
    this.dirty.clear();
  }
}
