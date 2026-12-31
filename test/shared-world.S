# D15 disposable shared scoreboard. COM1 carries one command at a time.
# A / B increments a score under a DOS range lock held until U or disconnect.
# A loser must see DOS error 33 both on lock and on direct overwrite.
.code16
.intel_syntax noprefix
.global start
start:
 mov dx,offset name
 mov ax,0x3d42                # read/write, deny none
 int 0x21
 jc fail
 mov bx,ax
 mov ax,0x4452                # RD
reply:
 mov dx,0x3f8
 out dx,al
 mov al,ah
 out dx,al
wait_host:
 mov dx,0x3fd
 sti
 hlt
 in al,dx
 test al,1
 jz wait_host
 mov dx,0x3f8
 in al,dx
 cmp al,'Q'
 je quit
 cmp al,'U'
 je unlock
 cmp al,'R'
 je inspect
 sub al,'A'
 cmp al,1
 ja fail
 xor ah,ah
 mov bp,ax
 mov ax,0x5c00
 call range
 jc denied
 call read_score
 inc byte ptr ds:[score+bp]
 call rewind
 mov dx,offset score
 mov cx,2
 mov ah,0x40
 int 0x21
 jc fail
 cmp ax,2
 jne fail
 mov ah,0x68
 int 0x21
 jc fail
inspect:
 call read_score
 mov ax,[score]
 jmp reply

denied:
 cmp ax,33
 jne fail
 call rewind
 mov dx,offset poison
 mov cx,2
 mov ah,0x40
 int 0x21
 jnc fail
 cmp ax,33
 jne fail
 mov ax,0x5858                # XX
 jmp reply
unlock:
 mov ax,0x5c01
 call range
 jc fail
 mov ax,0x4e55                # UN
 jmp reply
range:
 xor cx,cx
 xor dx,dx
 xor si,si
 mov di,2
 int 0x21
 ret
rewind:
 mov ax,0x4200
 xor cx,cx
 xor dx,dx
 int 0x21
 jc fail
 ret
read_score:
 call rewind
 mov ah,0x3f
 mov dx,offset score
 mov cx,2
 int 0x21
 jc fail
 cmp ax,2
 jne fail
 ret
quit:
 mov ah,0x3e
 int 0x21
 jc fail
 mov ax,0x4c00
 int 0x21
fail:
 mov dx,0x3f8
 mov al,'F'
 out dx,al
 out dx,al
 mov ax,0x4c01
 int 0x21
name: .asciz "C:\\SCORE.DAT"
poison: .ascii "!!"
score: .space 2
