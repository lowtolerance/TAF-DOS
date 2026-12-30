# TAFIPX.COM. The host installs this driver only for a private IPX room.
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x352f
 int 0x21
 mov [mux],bx
 mov [mux+2],es
 mov ax,0x351c
 int 0x21
 mov [tick],bx
 mov [tick+2],es
 mov dx,offset detect
 mov ax,0x252f
 int 0x21
 mov dx,offset interrupt
 mov ax,0x257a
 int 0x21
 mov dx,offset timer
 mov ax,0x251c
 int 0x21
 mov dx,offset stack_top + 15
 shr dx,4
 mov ax,0x3100
 int 0x21

mux: .long 0
tick: .long 0
detect:
 pushf
 cmp ax,0x7a00
 jne chain
 popf
 mov al,0xff
 push cs
 pop es
 mov di,offset entry
 iret
chain:
 popf
 jmp far ptr cs:[mux]

interrupt:
 cli
 call request
 call pump
 iret
entry:
 pushf
 cli
 call request
 call pump
 popf
 retf
timer:
 pushf
 cli
 call pump
 popf
 jmp far ptr cs:[tick]

# Register layout matches the TAF door API. Every pointer remains in the VM.
request:
 push ds
 push es
 pushad
 mov ax,ss
 movzx eax,ax
 shl eax,4
 movzx edx,sp
 add eax,edx
 mov dx,0x510
 out dx,eax
 popad
 pop es
 pop ds
 ret

# Keep callbacks off the interrupted application's stack. The host can only
# return an ECB supplied by this guest. A handler may post a new listen, but
# cannot recursively drain the queue. Never run more than eight per entry.
busy: .byte 0
old_ss: .word 0
old_sp: .word 0
pump:
 cmp byte ptr cs:[busy],0
 jne done
 mov byte ptr cs:[busy],8
 push ds
 push es
 pushad
 mov cs:[old_ss],ss
 mov cs:[old_sp],sp
 mov ax,cs
 mov ss,ax
 mov sp,offset stack_top
again:
 xor ax,ax
 mov bx,0xfffe
 call request
 test ax,ax
 jz finish
 cld
 mov al,0xff
 call far ptr es:[si+4]
 cli
 dec byte ptr cs:[busy]
 jnz again
finish:
 mov ss,cs:[old_ss]
 mov sp,cs:[old_sp]
 popad
 pop es
 pop ds
 mov byte ptr cs:[busy],0
done:
 ret
# Reserve stack space in the TSR's DOS memory block, not the COM file.
.set stack_top, . + 1024
