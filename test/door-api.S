# Exercise the multiplex ABI in an actual FreeDOS guest.
.code16
.intel_syntax noprefix
.global start
start:
 mov bx,0x4154
 mov ax,0xd600
 int 0x2f
 cmp ax,0xd6ff
 jne fail
 cmp cx,0x0100
 jne fail
 # A too-small buffer must remain untouched.
 mov di,offset buffer
 mov dx,1
 xor cx,cx
 mov ax,0xd602
 int 0x2f
 cmp ax,4
 jne fail
 cmp cx,0
 jne fail
 cmp byte ptr [buffer],0xa5
 jne fail
 # Reject a wrapping pointer, invalid memory and unknown function locally.
 mov di,0xfffe
 mov dx,64
 mov ax,0xd602
 int 0x2f
 cmp ax,3
 jne fail
 push ds
 mov ax,0xf000
 mov ds,ax
 xor si,si
 mov cx,1
 xor dx,dx
 mov ax,0xd609
 int 0x2f
 pop ds
 cmp ax,3
 jne fail
 mov ax,0xd6fe
 int 0x2f
 cmp ax,1
 jne fail
 # The service must preserve DI, SI, DX, BX, DS, ES.
 mov si,offset item
 mov cx,limit-item
 mov ax,0xd608
 int 0x2f
 test ax,ax
 jnz fail
 mov di,offset buffer
 mov dx,64
 mov cx,3
 mov ax,0xd607
 int 0x2f
 test ax,ax
 jnz fail
 cmp cx,3
 jne fail
 cmp word ptr [buffer],0xdb00
 jne fail
 cmp byte ptr [buffer+2],0xff
 jne fail
 mov ax,0xd609
 mov cx,3
 int 0x2f
 cmp ax,2
 jne fail
 mov al,'K'
 jmp report
fail:
 mov al,'X'
report:
 mov dx,0x3f8
 out dx,al
 mov ax,0x4c00
 int 0x21
item: .ascii "map="
.byte 0,0xdb,0xff
limit:
buffer: .fill 64,1,0xa5
