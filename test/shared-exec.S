# Rebuild twice as test/shared.S, with and without as --defsym CHILD=1.
.code16
.intel_syntax noprefix
.global start
start:
.ifdef CHILD
 mov bx,word ptr [0x81]
 mov dx,offset text
 mov cx,1
 mov ah,0x40
 int 0x21
 jc bad
 mov ah,0x3e
 int 0x21
 jc bad
 mov bx,word ptr [0x83]
 mov ah,0x40
 int 0x21
 jnc bad
 cmp ax,6
 jne bad
.else
 cli
 mov sp,0xff0
 sti
 mov bx,0x100
 mov ah,0x4a
 int 0x21
 jc bad
 mov dx,offset file
 xor cx,cx
 mov ah,0x3c
 int 0x21
 jc bad
 mov [handle],ax
 mov dx,offset file
 mov ax,0x3d82
 int 0x21
 jc bad
 mov [private],ax
 mov [cmdseg],ds
 mov [fcbseg],ds
 mov [fcbseg2],ds
 mov dx,offset child
 mov bx,offset params
 mov ax,0x4b00
 int 0x21
 jc bad
 mov ah,0x4d
 int 0x21
 test ax,ax
 jnz bad
 mov bx,[handle]
 mov dx,offset text+1
 mov cx,1
 mov ah,0x40
 int 0x21
 jc bad
 mov ah,0x3e
 int 0x21
 jc bad
 mov dx,0x3f8
 mov al,89
 out dx,al
.endif
 mov ax,0x4c00
 int 0x21
bad:
 mov dx,0x3f8
 mov al,70
 out dx,al
 mov ax,0x4c01
 int 0x21
text: .ascii "AB"
.ifndef CHILD
file: .asciz "EXEC.DAT"
child: .asciz "C:\\CHILD.COM"
params: .word 0,cmd
cmdseg: .word 0,0x5c
fcbseg: .word 0,0x6c
fcbseg2: .word 0
cmd: .byte 4
handle: .word 0
private: .word 0
.byte 13
.endif
