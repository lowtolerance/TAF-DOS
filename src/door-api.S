# TAFAPI.COM, 386 real mode. INT 2Fh multiplex, signature BX='TA'.
# Chain unrelated requests, including the SHARE installation check.
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x352f
 int 0x21
 mov [old],bx
 mov [old+2],es
 mov dx,offset service
 mov ax,0x252f
 int 0x21
 mov dx,offset end + 15
 shr dx,4
 mov ax,0x3100
 int 0x21

old: .long 0
service:
 pushf
 cmp ah,0xd6
 jne chain
 cmp bx,0x4154
 jne chain
 test al,al
 jnz request
 popf
 mov ax,0xd6ff
 mov cx,0x0100
 iret
chain:
 popf
 jmp far ptr cs:[old]
request:
 popf
 push ds
 push es
 pushad
 # The private port receives the physical address of the saved registers.
 mov ax,ss
 movzx eax,ax
 shl eax,4
 movzx edx,sp
 add eax,edx
 mov dx,0x508
 out dx,eax
 popad
 pop es
 pop ds
 iret
end:
