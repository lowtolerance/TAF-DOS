# FreeDOS character device, 386 real mode, load at CS:0000.
# TAF$ marks the resident service. Applications use INT 2Fh, not DOS file I/O.
.code16
.intel_syntax noprefix
.global start
start:
 .long -1
 .word 0x8000
 .word strategy, interrupt
 .ascii "TAF$    "

packet: .long 0
strategy:
 mov cs:[packet],bx
 mov cs:[packet+2],es
 retf

interrupt:
 pushf
 push ax
 push bx
 push ds
 push es
 les bx,cs:[packet]
 cmp byte ptr es:[bx+2],0
 je initialize
 # This device does not accept input or output requests.
 mov ax,0x8103
finish:
 mov es:[bx+3],ax
 pop es
 pop ds
 pop bx
 pop ax
 popf
 retf

.include "door-api-mux.inc"

# The boot loader can reclaim this initialization code after our return.
initialize:
 # Swap the vector in one critical section. FreeDOS is still booting and
 # the DOS services used by the COM installer may not yet be available.
 cli
 xor ax,ax
 mov ds,ax
 mov ax,[0x2f*4]
 mov cs:[old],ax
 mov ax,[0x2f*4+2]
 mov cs:[old+2],ax
 mov word ptr [0x2f*4],offset service
 mov [0x2f*4+2],cs
 mov word ptr es:[bx+14],offset end
 mov es:[bx+16],cs
 mov ax,0x0100
 jmp finish
