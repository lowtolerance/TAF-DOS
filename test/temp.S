# Create a temporary file on the shared drive, write it, then rename it.
# Rebuild with node scripts/door-api-build.mjs
.code16
.intel_syntax noprefix
.global start
start:
 mov dx,offset path
 xor cx,cx
 mov ah,0x5a
 int 0x21
 jc failed
 mov bx,ax
 mov dx,offset text
 mov cx,3
 mov ah,0x40
 int 0x21
 jc failed
 mov ah,0x3e
 int 0x21
 jc failed
 mov dx,offset path
 mov di,offset final
 mov ah,0x56
 int 0x21
 jc failed
 mov al,84
 xor ah,ah
 jmp finish
failed:
 mov ax,0x0146
finish:
 mov dx,0x3f8
 out dx,al
 mov al,ah
 mov ah,0x4c
 int 0x21
final: .asciz "SCORES.DAT"
text: .ascii "NEW"
path: .asciz "C:\\"
 .space 13
