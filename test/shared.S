# Rebuild with GNU as --32, ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start.
.code16
.intel_syntax noprefix
.global start
start:
 mov dx,offset folder
 mov ah,0x39
 int 0x21
 jc failed
 mov ah,0x3b
 int 0x21
 jc failed
 xor dx,dx
 mov si,offset name
 mov ah,0x47
 int 0x21
 jc failed
 cmp word ptr [name],0x4c50
 jne failed
 mov ax,0x6c00
 mov bx,0x42
 xor cx,cx
 mov dx,0x11
 mov si,offset file
 int 0x21
 jc failed
 cmp cx,2
 jne failed
 mov bx,ax
 mov ah,0x45
 int 0x21
 jc failed
 mov bp,ax
 mov dx,offset text
 mov cx,2
 mov ah,0x40
 int 0x21
 jc failed
 mov ah,0x68
 int 0x21
 jc failed
 mov ah,0x3e
 int 0x21
 jc failed
 mov bx,bp
 mov dx,offset text+2
 mov cx,1
 mov ah,0x40
 int 0x21
 jc failed
 mov ax,0x6a00
 int 0x21
 jc failed
 mov ah,0x3e
 int 0x21
 jc failed
 mov dx,0x3f8
 mov al,83
 out dx,al
 mov ax,0x4c00
 int 0x21
failed:
 mov dx,0x3f8
 mov al,70
 out dx,al
 mov ax,0x4c01
 int 0x21
folder: .asciz "PLAYERS"
file: .asciz "ONE.DAT"
text: .ascii "BBS"
name: .space 64
