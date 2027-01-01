# Assembled twice. Catch the falling crates or dodge the falling rocks.
.code16
.intel_syntax noprefix
.text
.global _start
_start:
 mov ax,0x13
 int 0x10
 mov ax,0xa000
 mov es,ax
 mov bx,144
 mov si,8
 mov bp,0
next:
 xor ah,ah
 int 0x1a
 cmp dx,[stamp]
 je next
 mov [stamp],dx
 in al,0x61
 and al,252
 out 0x61,al
 mov di,bx
 add di,57600
 xor al,al
 mov dx,32
 call box
 mov di,si
 xor al,al
 mov dx,12
 call box
 mov ah,1
 int 0x16
 jz move
 xor ah,ah
 int 0x16
 cmp al,'1'
 jne right
 cmp bx,16
 jb move
 sub bx,16
 jmp click
right:
 cmp al,'2'
 jne move
 cmp bx,272
 ja move
 add bx,16
click:
 mov cx,2600
 call beep
move:
.if DODGE
 add si,1600
.else
 add si,960
.endif
 cmp si,57600
 jb paint
 mov ax,si
 xor dx,dx
 mov cx,320
 div cx
 sub dx,bx
 add dx,11
 cmp dx,43
.if DODGE
 jb miss
.else
 jae miss
.endif
 add bp,6
 cmp bp,312
 jb score
 xor bp,bp
score:
 mov di,bp
 mov dx,5
 mov al,10
 call box
 mov cx,1250
 jmp signal
miss:
 xor bp,bp
 xor ax,ax
 xor di,di
 mov cx,1280
 rep stosw
 mov cx,5100
signal:
 call beep
 mov ax,[stamp]
 imul ax,ax,73
 xor dx,dx
 mov cx,290
 div cx
 mov si,dx
 add si,2568
paint:
 mov di,bx
 add di,57600
 mov al,11
 mov dx,32
 call box
 mov di,si
 mov al,14-2*DODGE
 mov dx,12
 call box
 jmp next
box:
 push bx
 mov bx,8
row:
 mov cx,dx
 rep stosb
 add di,320
 sub di,dx
 dec bx
 jnz row
 pop bx
 ret
beep:
 mov al,0xb6
 out 0x43,al
 mov ax,cx
 out 0x42,al
 mov al,ah
 out 0x42,al
 in al,0x61
 or al,3
 out 0x61,al
 ret
stamp: .word 0
