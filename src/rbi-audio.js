// Convert the guest's signed mono blocks to changes of a constant RBI
// voice. Preserve speaker transitions, quantize other sources to 8 bits.
export function dosAudio() {
  const sound={clock:22050,rate:22050,waves:[[1]],voices:[{bus:0,vol:128}],
    buses:[Array.from({length:256},(_,i)=>(i-128)*256)]};
  const blocks=[];
  let level=128;
  return {sound,push(block){
    if(block.length!==882) throw new RangeError('Expected 20ms DOS audio');
    if(blocks.length===6) blocks.shift();
    blocks.push(block);
  },pcm(){const b=Buffer.concat(blocks);blocks.length=0;return b;},reset(){level=128;},frame(){
    const events=[];
    let total=0;
    for(const block of blocks) {
      for(let i=0;i<882;i+=2) {
        const value=128+(block.readInt16LE(i)>>8);
        if(value!==level) events.push([total,0,1,level=value]);
        total++;
      }
    }
    blocks.length=0;
    return {events,total};
  }};
}
