# GNU as --32 redirect.S -o /tmp/r.o
# ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start /tmp/r.o -o /tmp/r.com
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x3521
 int 0x21
 mov [old],bx
 mov [old+2],es
 mov ax,0x352f
 int 0x21
 mov [mux],bx
 mov [mux+2],es
 mov dx,offset installed
 mov ax,0x252f
 int 0x21
 mov dx,offset hook
 mov ax,0x2521
 int 0x21
 mov dx,32
 mov ax,0x3100
 int 0x21
old: .long 0
mux: .long 0
# Limit SHARE installation reporting to application callers loaded above
# this resident program. FreeDOS itself expects a private SHARE API.
installed:
 cmp ax,0x1000
 jne pass
 push bp
 mov bp,sp
 push dx
 mov dx,cs
 cmp [bp+4],dx
 pop dx
 pop bp
 jbe pass
 mov al,255
 iret
pass:
 jmp far ptr cs:[mux]
# Only intercept handle APIs. Preserve the original flags and full EAX/EDX
# when forwarding an unrelated interrupt to the kernel.
hook:
 pushf
 test ah,ah
 jz dispatch
 cmp ah,0x39
 jb bypass
 cmp ah,0x6c
 ja bypass
 cmp ah,0x4b
 je bypass
dispatch:
 popf
 push eax
 push edx
 pushf
 push ds
 push es
 pusha
 mov ah,0x62
 pushf
 call far ptr cs:[old]
 push bx
 mov ah,0x2f
 pushf
 call far ptr cs:[old]
 push es
 push bx
 mov ah,0x19
 pushf
 call far ptr cs:[old]
 push ax
 mov ax,ss
 movzx eax,ax
 shl eax,4
 movzx edx,sp
 add eax,edx
 mov dx,0x504
 out dx,eax
 in al,dx
 add sp,8
 test al,al
 popa
 pop es
 pop ds
 jz chain
 popf
 add sp,8
 iret
bypass:
 popf
 jmp far ptr cs:[old]
chain:
 popf
 pop edx
 pop eax
 jmp far ptr cs:[old]
