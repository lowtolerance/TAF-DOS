// The host owns routing. Only UART status, bounded byte runs and IPX
// datagrams cross this channel. There is no v86 Ethernet device or host NIC.
export function installNetwork(vm,port,profile,installIpx) {
  let active=false, pending=0, queued=[], scheduled=false;
  const uart=profile.serial && vm.v86.cpu.devices.uart0;
  const post=net=>port.postMessage({net});
  function send(net) {
    if (!active || pending>=32) return false;
    pending++;
    post(net);
    return true;
  }
  function overflow() {
    active=false;
    port.postMessage({blocked:true,bootError:'DOS UART queue overflow'});
  }
  function flush() {
    scheduled=false;
    if (active && queued.length && !send({bytes:Uint8Array.from(queued)})) overflow();
    queued=[];
  }
  const ipx=profile.ipx && installIpx(vm,{...profile,send:packet=>send({packet})});
  if (profile.serial) {
    if (!Array.isArray(uart?.input)) throw Error('Unexpected v86 UART layout');
    vm.serial_set_carrier_detect(0,false);
    vm.add_listener('serial0-output-byte',value=>{
      if (!active) return;
      queued.push(value);
      if (queued.length===2048) {
        if (!send({bytes:Uint8Array.from(queued)})) overflow();
        queued=[];
      }
      else if (!scheduled) { scheduled=true;setImmediate(flush); }
    });
    if (profile.serial==='modem') vm.add_listener('serial0-data-terminal-ready-output',high=>{
      if (active && !high) {
        flush();
        if (!send({dtr:false})) overflow();
      }
    });
  }
  return {
    start(){ active=true;post({ready:true}); },
    receive(m) {
      if (!active) return;
      if (m.ack) { if (pending) pending--;return; }
      if (m.offline) {
        active=false;
        if (uart) {
          vm.serial_set_carrier_detect(0,false);
          vm.serial_set_ring_indicator(0,false);
          vm.serial_set_clear_to_send(0,false);
          vm.serial_set_data_set_ready(0,false);
        }
        return;
      }
      if (m.packet && ipx) ipx.receive(m.packet);
      if (uart) {
        if (typeof m.carrier==='boolean') vm.serial_set_carrier_detect(0,m.carrier);
        if (typeof m.ring==='boolean') vm.serial_set_ring_indicator(0,m.ring);
        if (m.bytes) {
          if (uart.input.length+m.bytes.length>65536) return overflow();
          vm.serial_send_bytes(0,m.bytes);
        }
      }
      post({ack:true});
    },
    stop(){ flush();active=false; },
  };
}
