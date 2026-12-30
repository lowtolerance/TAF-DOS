# A boot sector with the few INT 21h calls TAFIDLE.COM needs to install.
# Sector 2 holds the driver. Byte 509 selects the program that then runs.
# Rebuild with node scripts/door-api-build.mjs
.code16
.intel_syntax noprefix
.global start
.equ ORG,0x7b00
start:
 jmp 0:begin+ORG
begin:
 cli
 xor ax,ax
 mov ds,ax
 mov es,ax
 mov ss,ax
 mov sp,0x7000
 mov word ptr [0x84],offset dos+ORG
 mov word ptr [0x86],0
 sti
 mov ax,0x1000
 mov es,ax
 mov ax,0x0201
 mov bx,0x100
 mov cx,2
 mov dx,0
 int 0x13
 mov ax,0x1000
 mov ds,ax
 mov word ptr [0x2c],0
 push ax
 push 0x100
 retf
dos:
 cmp ah,0x35
 je get
 cmp ah,0x25
 je set
 # Terminate and stay resident continues with the selected program.
 mov ax,cs
 mov ds,ax
 mov ss,ax
 mov sp,0x7000
 sti
 mov ax,0xb800
 mov es,ax
 mov dx,0x3f8
 mov al,33
 out dx,al
again:
 mov bl,[mode+ORG]
 cmp bl,1
 jne 1f
 inc word ptr es:[0]
1:
 cmp bl,2
 jne 2f
 mov ecx,60000
5:
 dec ecx
 jnz 5b
2:
 cmp bl,3
 jne 3f
 cli
3:
 mov ah,1
 int 0x16
 jz again
 xor ah,ah
 int 0x16
 mov dx,0x3f8
 out dx,al
 jmp again
get:
 push ds
 xor bx,bx
 mov ds,bx
 mov bl,al
 shl bx,2
 les bx,[bx]
 pop ds
 iret
set:
 push es
 push bx
 xor bx,bx
 mov es,bx
 mov bl,al
 shl bx,2
 mov es:[bx],dx
 mov es:[bx+2],ds
 pop bx
 pop es
 iret
.org 509
mode: .byte 0
.word 0xaa55
