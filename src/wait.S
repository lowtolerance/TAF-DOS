# Checkpoint boundary. No caller disk access here. Read a fresh DOS date and
# clock on resume, since a frozen guest may have booted on a different day.
.code16
.intel_syntax noprefix
.global start
start:
 mov dx,0x506
wait_ready:
 in al,dx
 test al,al
 jz wait_ready
 mov di,offset clock
 mov cx,8
next:
 in al,dx
 stosb
 loop next
 mov cx,word ptr [clock]
 mov dx,word ptr [clock+2]
 mov ah,0x2b
 int 0x21
 mov cx,word ptr [clock+4]
 mov dx,word ptr [clock+6]
 mov ah,0x2d
 int 0x21
 mov ah,0x0d
 int 0x21
 mov ax,0x4c00
 int 0x21
clock: .space 8
