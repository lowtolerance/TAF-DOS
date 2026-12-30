# COM1 FOSSIL service for a single v86 DOS guest. Serial traffic is exclusively
# over the guest UART. Keep COM2 (the supervisor) and all other BIOS ports intact.
# Rebuild with node scripts/fossil-build.mjs
.code16
.intel_syntax noprefix
.global start
.equ DATA,0x3f8
.equ IER,0x3f9
.equ LCR,0x3fb
.equ MCR,0x3fc
.equ LSR,0x3fd
.equ MSR,0x3fe
.equ SIZE,512
.equ MAXFN,0x1b
start:
 mov ax,0x3514
 int 0x21
 cmp word ptr es:[bx+6],0x1954
 je duplicate
 mov word ptr [previous],bx
 mov word ptr [previous+2],es
 mov word ptr [info+6],cs
 # Our resident code does not need the invoking shell environment.
 mov ax,[0x2c]
 test ax,ax
 jz 1f
 mov es,ax
 mov ah,0x49
 int 0x21
 mov word ptr [0x2c],0
1:
 mov dx,offset service
 mov ax,0x2514
 int 0x21
 mov dx,offset resident_end + 15
 shr dx,4
 mov ax,0x3100
 int 0x21
duplicate:
 mov ax,0x4c01
 int 0x21
previous: .long 0
saved_irq: .long 0
saved_mask: .byte 0
active: .byte 0
flow: .byte 0
control: .byte 0
saw_ctrl: .byte 0
paused: .byte 0
inhibit_rx: .byte 0
modem: .byte 0
rx_head: .word 0
rx_count: .word 0
tx_head: .word 0
tx_count: .word 0
divisors: .word 6,3,384,192,96,48,24,12
info: .word 19
 .byte 5,1
 .word identity,0
 .word SIZE,SIZE,SIZE,SIZE
 .byte 80,25
params: .byte 0x23
identity: .asciz "TAF-DOS COM1"

service:
 jmp enter
 .fill 6-(.-service),1,0x90
 .word 0x1954
 .byte MAXFN
enter:
 # Port-independent functions either ignore DX or use it as coordinates.
 cmp ah,7
 je timer
 cmp ah,0x0d
 je dispatch
 cmp ah,0x0e
 je dispatch
 cmp ah,0x11
 jb port
 cmp ah,0x13
 jbe dispatch
 cmp ah,0x15
 je dispatch
port:
 # Global driver discovery also works with DX = -1. Only handle COM1.
 or dx,dx
 jz dispatch
 cmp dx,0xffff
 jne chain
 cmp ah,4
 je identify
 cmp ah,0x1b
 je dispatch
chain:
 jmp far ptr cs:[previous]
timer:
 mov ax,0x121c
 mov dx,55
 iret
identify:
 mov ax,0x1954
 mov bx,0x500 + MAXFN
 iret
dispatch:
 # Allow BIOS serial I/O before activation and after deactivation.
 cmp byte ptr cs:[active],0
 jne 1f
 cmp ah,4
 jb chain
 je 1f
 cmp ah,0x1b
 jae 1f
 cmp ah,0x0d
 jb chain
1:
 cmp ah,0x1d
 ja chain
 # Stack frame indexed from BP: DI SI BP SP BX DX CX AX ES DS IP CS flags.
 push ds
 push es
 pusha
 mov bp,sp
 push cs
 pop ds
 cld
 mov bl,ah
 xor bh,bh
 shl bx,1
 jmp word ptr [functions+bx]
functions:
 .word configure,send_wait,get_wait,status,activate,deactivate,dtr,timer
 .word flush,purge_tx,purge_rx,send_now,peek,key_peek,key_get,set_flow
 .word set_control,set_cursor,get_cursor,screen,unsupported,screen,unsupported,unsupported
 .word read_block,write_block,set_break,get_info,activate,deactivate
unsupported:
 mov ax,0xffff
result:
 mov [bp+14],ax
done:
 popa
 pop es
 pop ds
 iret
activate:
 cmp byte ptr [active],0
 jne installed
 # Save the prior IRQ4 vector and the PIC's IRQ4 mask only. Update both with
 # interrupts disabled. Later calls to deactivate restore them.
 push es
 xor ax,ax
 mov es,ax
 push eax
 mov eax,es:[0x30]
 mov dword ptr [saved_irq],eax
 pop eax
 mov word ptr es:[0x30],offset irq4
 mov es:[0x32],cs
 pop es
 in al,0x21
 mov [saved_mask],al
 and al,0xef
 out 0x21,al
 mov byte ptr [active],1
 mov al,[params]
 call set_params
 mov dx,MCR
 mov al,0x0b
 out dx,al
 call pump
installed:
 mov word ptr [bp+8],0x500 + MAXFN
 mov ax,0x1954
 jmp result
deactivate:
 cmp byte ptr [active],0
 je done
 call release_rx
 mov byte ptr [active],0
 mov dx,IER
 xor al,al
 out dx,al
 in al,0x21
 and al,0xef
 mov ah,[saved_mask]
 and ah,0x10
 or al,ah
 out 0x21,al
 xor ax,ax
 mov es,ax
 push eax
 mov eax,dword ptr [saved_irq]
 mov es:[0x30],eax
 pop eax
 xor ax,ax
 mov [rx_count],ax
 mov [tx_count],ax
 mov [flow],al
 mov [control],al
 mov [paused],al
 mov [saw_ctrl],al
 mov [inhibit_rx],al
 jmp done
configure:
 call set_params
 jmp status
set_params:
 mov [params],al
 xor bh,bh
 mov bl,al
 shr bl,5
 shl bl,1
 mov dx,LCR
 mov al,0x80
 out dx,al
 mov dx,DATA
 mov ax,[divisors+bx]
 out dx,al
 inc dx
 mov al,ah
 out dx,al
 mov dx,LCR
 mov al,[params]
 and al,0x1f
 out dx,al
 ret
dtr:
 mov dx,MCR
 in al,dx
 and al,0xfe
 mov ah,[bp+14]
 and ah,1
 or al,ah
 out dx,al
 jmp done
set_break:
 mov dx,LCR
 in al,dx
 and al,0xbf
 test byte ptr [bp+14],1
 jz 1f
 or al,0x40
1:
 out dx,al
 jmp done
set_flow:
 call release_rx
 mov al,[bp+14]
 and al,11
 mov [flow],al
 test al,1
 jnz 1f
 mov byte ptr [paused],0
1:
 call pump
 jmp done
set_control:
 mov [control],al
 call pump
 xor ax,ax
 xchg [saw_ctrl],al
 jmp result
key_peek:
 mov ah,1
 int 0x16
 jz unsupported
 jmp result
key_get:
 xor ah,ah
 int 0x16
 jmp result
set_cursor:
 mov dx,[bp+10]
 mov ah,2
 xor bh,bh
 int 0x10
 jmp done
get_cursor:
 mov ah,3
 xor bh,bh
 int 0x10
 mov [bp+10],dx
 jmp done
screen:
 mov ah,0x0e
 mov bx,7
 int 0x10
 jmp done
get_info:
 call pump
 mov ax,SIZE
 sub ax,[rx_count]
 mov [info+10],ax
 mov ax,SIZE
 sub ax,[tx_count]
 mov [info+14],ax
 mov si,offset info
 cmp cx,19
 jbe 1f
 mov cx,19
1:
 mov ax,cx
 rep movsb
 jmp result
purge_tx:
 mov word ptr [tx_count],0
 jmp done
purge_rx:
 mov word ptr [rx_count],0
 mov cx,0xffff
1:
 mov dx,LSR
 in al,dx
 test al,1
 jz 2f
 mov dx,DATA
 in al,dx
 loop 1b
2:
 call pump
 jmp done
status:
 call pump
 call flags
 jmp result
flags:
 mov al,[modem]
 or al,8
 xor ah,ah
 cmp word ptr [tx_count],SIZE
 jae 1f
 or ah,0x20
 cmp word ptr [tx_count],0
 jne 1f
 or ah,0x40
1:
 cmp word ptr [rx_count],0
 je 2f
 or ah,1
2:
 ret
# A blocking request sleeps until a serial or clock interrupt. Bound waits to
# about five seconds. Never enable interrupts if caller entered with IF clear.
ticks:
 push ds
 xor ax,ax
 mov ds,ax
 mov ax,[0x46c]
 pop ds
 ret
await_irq:
 test byte ptr [modem],0x80
 jz timeout
 test word ptr [bp+24],0x200
 jz timeout
 call ticks
 sub ax,si
 cmp ax,91
 jae timeout
 sti
 hlt
 cli
 ret
timeout:
 pop ax
 mov ax,0x8000
 jmp result
get_wait:
 call ticks
 mov si,ax
1:
 call pump
 cmp word ptr [rx_count],0
 jne 2f
 call await_irq
 jmp 1b
2:
 call take
 push ax
 call pump
 call flags
 pop dx
 mov al,dl
 jmp result
peek:
 call pump
 cmp word ptr [rx_count],0
 je unsupported
 mov bx,[rx_head]
 xor ax,ax
 mov al,[rx+bx]
 jmp result
send_wait:
 call ticks
 mov si,ax
1:
 call pump
 cmp word ptr [tx_count],SIZE
 jb 2f
 call await_irq
 jmp 1b
2:
 mov al,[bp+14]
 call put
 jmp status
send_now:
 call pump
 xor ax,ax
 cmp word ptr [tx_count],SIZE
 jae result
 mov al,[bp+14]
 call put
 call pump
 mov ax,1
 jmp result
flush:
 call ticks
 mov si,ax
1:
 call pump
 cmp word ptr [tx_count],0
 je done
 call await_irq
 jmp 1b
read_block:
 call pump
 cmp cx,[rx_count]
 jbe 1f
 mov cx,[rx_count]
1:
 mov si,cx
 jcxz block_done
2:
 call take
 stosb
 loop 2b
 jmp block_done
write_block:
 call pump
 mov si,SIZE
 sub si,[tx_count]
 cmp cx,si
 jae 1f
 mov si,cx
1:
 mov cx,si
 jcxz block_done
2:
 mov al,es:[di]
 inc di
 call put
 loop 2b
block_done:
 call pump
 mov ax,si
 jmp result
take:
 mov bx,[rx_head]
 mov al,[rx+bx]
 inc bx
 and bx,SIZE-1
 mov [rx_head],bx
 dec word ptr [rx_count]
 ret
put:
 mov bx,[tx_head]
 add bx,[tx_count]
 and bx,SIZE-1
 mov [tx+bx],al
 inc word ptr [tx_count]
 ret

irq4:
 push ds
 pusha
 push cs
 pop ds
 call pump
 mov al,0x20
 out 0x20,al
 popa
 pop ds
 iret
# Pump is called with IF clear, clobbers AX, BX and DX only. The v86 UART
# queues incoming bytes while IRQs are masked and accepts writes immediately.
pump:
 cmp byte ptr [active],0
 je return
 mov dx,MSR
 in al,dx
 mov [modem],al
collect:
 cmp word ptr [rx_count],SIZE
 jae pressure
 mov dx,LSR
 in al,dx
 test al,1
 jz pressure
 mov dx,DATA
 in al,dx
 test byte ptr [flow],1
 jz store
 cmp al,0x13
 jne 1f
 mov byte ptr [paused],1
 jmp collect
1:
 cmp al,0x11
 jne store
 mov byte ptr [paused],0
 jmp collect
store:
 test byte ptr [control],1
 jz 1f
 cmp al,3
 je 2f
 cmp al,11
 jne 1f
2:
 mov byte ptr [saw_ctrl],1
1:
 mov bx,[rx_head]
 add bx,[rx_count]
 and bx,SIZE-1
 mov [rx+bx],al
 inc word ptr [rx_count]
 jmp collect
pressure:
 # Do not spin in IRQ4 when the guest has not drained the receive FIFO.
 mov dx,IER
 mov al,9
 cmp word ptr [rx_count],SIZE
 jb 1f
 mov al,8
1:
 out dx,al
 cmp word ptr [rx_count],384
 jae throttle
 cmp word ptr [rx_count],128
 ja drain
 call release_rx
 jmp drain
release_rx:
 cmp byte ptr [inhibit_rx],0
 je return
 test byte ptr [inhibit_rx],8
 jz 2f
 mov dx,DATA
 mov al,0x11
 out dx,al
2:
 mov byte ptr [inhibit_rx],0
 mov dx,MCR
 in al,dx
 or al,2
 out dx,al
 ret
throttle:
 cmp byte ptr [inhibit_rx],0
 jne drain
 mov al,[flow]
 and al,10
 mov [inhibit_rx],al
 test al,8
 jz 1f
 mov dx,DATA
 mov al,0x13
 out dx,al
1:
 test byte ptr [inhibit_rx],2
 jz drain
 mov dx,MCR
 in al,dx
 and al,0xfd
 out dx,al
drain:
 cmp byte ptr [paused],0
 jne return
 test byte ptr [control],2
 jnz return
 test byte ptr [flow],2
 jz transmit
 test byte ptr [modem],0x10
 jz return
transmit:
 cmp word ptr [tx_count],0
 je return
 mov dx,LSR
 in al,dx
 test al,0x20
 jz return
 mov bx,[tx_head]
 mov al,[tx+bx]
 mov dx,DATA
 out dx,al
 inc bx
 and bx,SIZE-1
 mov [tx_head],bx
 dec word ptr [tx_count]
 jmp transmit
return:
 ret
rx: .space SIZE
tx: .space SIZE
resident_end:
