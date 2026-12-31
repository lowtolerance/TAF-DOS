# Beacon Relay. One copy per node. G launches a token at node 1.
# Only the VGA keyboard and display are controlled by the test harness.
.code16
.intel_syntax noprefix
.global start
.equ socket,0x1545                  # IPX socket 4515h in network order
.equ status_cell,2*(80*12+36)

start:
 jmp setup
# Patched at offsets 2 and 3 in each disposable copy of the COM file.
nodes: .byte 0
world: .byte 0
setup:
 mov ax,3
 int 0x10
 mov ah,1
 mov cx,0x2000
 int 0x10
 cld
 mov ax,0x7a00
 int 0x2f
 cmp al,0xff
 jne fail
 push ds
 pop es
 mov si,offset address
 mov bx,8
 int 0x7a
 cmp dword ptr [address],0x04030201
 jne fail
 cmp dword ptr [address+4],0
 jne fail
 cmp byte ptr [address+8],0
 jne fail
 mov al,[node]
 test al,al
 jz fail
 cmp al,[nodes]
 ja fail
 mov [sender],al
 mov ah,al
 dec ah
 jnz 1f
 mov ah,[nodes]
1:
 mov [previous],ah
 cmp al,[nodes]
 jb 2f
 xor al,al
2:
 inc al
 mov [destination],al
 mov [recipient],al
 mov [tx+33],al
 mov al,[world]
 mov [tag],al
 mov al,[nodes]
 mov [size_tag],al
 call scenery

 mov byte ptr [stage],'B'
 mov dx,socket
 xor ax,ax
 xor bx,bx
 int 0x7a
 test al,al
 jnz fail
 cmp dx,socket
 jne fail
 mov byte ptr [bound],1
 mov [rx+38],ds
 mov [tx+38],ds
 call listen
 mov si,offset ready
 mov ah,0x1e
 call status

poll:
 # Wake on keyboard input or the next BIOS tick, with no busy waiting.
 sti
 hlt
 cmp byte ptr [rx+8],0
 je arrived
 mov ah,1
 int 0x16
 jz poll
 xor ah,ah
 int 0x16
 or al,0x20
 cmp al,'q'
 je quit
 cmp al,'g'
 jne poll
 cmp byte ptr [node],1
 jne poll
 cmp byte ptr [pending],0
 jne poll
 mov byte ptr [pending],1
 mov ax,[laps]
 inc ax
 call send
 jmp poll

arrived:
 mov byte ptr [stage],'D'
 cmp byte ptr [rx+9],0
 jne fail
 cmp word ptr [packet+2],0x2600      # 30 byte header, 8 byte token
 jne fail
 cmp byte ptr [packet+5],4
 jne fail
 cmp word ptr [packet+16],socket
 jne fail
 cmp word ptr [packet+28],socket
 jne fail
 mov si,offset packet+6
 mov di,offset address
 mov cx,10
 repe cmpsb
 jne fail
 mov si,offset packet+18
 mov di,offset address
 mov cx,9
 repe cmpsb
 jne fail
 mov al,[previous]
 cmp [packet+27],al
 jne fail
 cmp [packet+35],al
 jne fail
 mov byte ptr [stage],'E'
 cmp word ptr [packet+30],0x5242
 jne fail
 mov al,[world]
 cmp [packet+32],al
 jne fail
 mov al,[nodes]
 cmp [packet+33],al
 jne fail
 mov al,[node]
 cmp [packet+34],al
 jne fail
 mov byte ptr [stage],'F'
 cmp al,1
 jne expected
 cmp byte ptr [pending],1
 jne fail
 mov byte ptr [pending],0
expected:
 inc word ptr [laps]
 mov ax,[laps]
 cmp [packet+36],ax
 jne fail

 # A successor is allowed to answer immediately. Re-arm before sending.
 call listen
 cmp byte ptr [node],1
 je scored
 mov ax,[laps]
 call send
scored:
 mov ax,[laps]
 mov di,offset lap_digits
 mov al,ah
 call hexbyte
 mov al,byte ptr [laps]
 call hexbyte
 call beacons
 mov si,offset score
 mov ah,0x1f
 call status
 jmp poll

listen:
 mov byte ptr [stage],'C'
 mov si,offset rx
 mov bx,4
 int 0x7a
 test al,al
 jnz fail
 ret
send:
 mov [sequence],ax
 mov byte ptr [stage],'7'
 mov si,offset tx
 mov bx,3
 int 0x7a
 test al,al
 jnz fail
 cmp word ptr [tx+8],0
 jne fail
 ret
fail:
 mov si,offset error
 mov ah,0x4f
 call status
 # Keep the failure visible until the host collects the frame.
1:
 xor ah,ah
 int 0x16
 or al,0x20
 cmp al,'q'
 jne 1b
quit:
 cmp byte ptr [bound],0
 je exit
 mov bx,1
 mov dx,socket
 int 0x7a
exit:
 mov ax,0x4c00
 int 0x21

hexbyte:
 mov ah,al
 shr al,4
 call nibble
 mov al,ah
 and al,15
nibble:
 mov bx,offset digits
 xlat
 stosb
 ret

# Publish the whole status from a prepared buffer.
status:
 mov di,offset line
 mov cx,8
1:
 lodsb
 stosw
 loop 1b
 push es
 push 0xb800
 pop es
 mov si,offset line
 mov di,status_cell
 mov cx,8
 rep movsw
 pop es
 ret

.macro bar row,col,width,color,glyph
 mov di,2*(80*\row+\col)
 mov ax,(\color<<8)+\glyph
 mov cx,\width
 rep stosw
.endm
.macro label row,col,color,str
 mov di,2*(80*\row+\col)
 mov si,offset \str
 mov ah,\color
 call text
.endm
text:
 lodsb
 test al,al
 jz 1f
 stosw
 jmp text
1:
 ret

# Flash the lighthouse pair as each station receives the token.
beacons:
 push es
 push 0xb800
 pop es
 mov ah,0x1e
 mov bh,0x19
 test byte ptr [laps],1
 jz 1f
 xchg ah,bh
1:
 mov di,2*(80*11+10)
 call beam
 mov di,2*(80*11+58)
 mov ah,bh
 call beam
 pop es
 ret
beam:
 mov al,0xb0
 stosw
 inc al
 stosw
 inc al
 stosw
 mov al,0xdb
 mov cx,6
 rep stosw
 mov al,0xb2
 stosw
 dec al
 stosw
 dec al
 stosw
 ret

.macro lighthouse x
 bar 9,\x+1,2,0x1c,0xdc
 bar 10,\x-1,6,0x1c,0xdc
 bar 12,\x-1,6,0x1b,0xdf
 bar 13,\x,4,0x1f,0xdb
 bar 14,\x,4,0x1c,0xdb
 bar 15,\x,4,0x1f,0xdb
 bar 16,\x-1,6,0x1c,0xdb
 bar 17,\x-1,6,0x1f,0xdb
 bar 18,\x-2,8,0x18,0xdb
.endm

scenery:
 mov di,offset world_digits
 mov al,[world]
 call hexbyte
 mov al,[node]
 add al,'0'
 mov [local_id],al
 mov al,[nodes]
 add al,'0'
 mov [total],al
 push es
 push 0xb800
 pop es
 bar 0,0,2000,0x10,32
 bar 0,0,80,0x31,0xb0
 bar 1,0,80,0x30,32
 label 1,4,0x3f,title
 label 1,60,0x30,info
 bar 2,0,80,0x13,0xdf
 label 4,5,0x1b,stars
 label 5,8,0x17,path
 label 5,57,0x1e,number
 bar 7,8,64,0x19,0xc4
 # Stations are centered on the line. Yellow marks the local station.
 movzx bx,byte ptr [nodes]
 shl bx,3
 mov di,2*(80*7+42)
 sub di,bx
 mov bl,1
stations:
 mov ah,0x1b
 cmp bl,[node]
 jne 1f
 mov ah,0x1e
1:
 mov al,0xde
 stosw
 mov al,bl
 add al,'0'
 stosw
 mov al,0xdd
 stosw
 add di,10
 inc bl
 cmp bl,[nodes]
 jbe stations
 bar 10,29,22,0x1b,0xcd
 bar 14,29,22,0x1b,0xcd
 label 12,29,0x1b,left
 label 12,47,0x1b,right
 label 16,5,0x19,stars
 bar 19,0,80,0x13,0xb0
 bar 20,0,80,0x31,0xb1
 bar 21,0,80,0x03,0xdf
 label 18,3,0x1f,islands
 label 19,3,0x18,coast
 lighthouse 14
 lighthouse 62
 call beacons
 bar 22,0,240,0x07,32
 label 23,7,0x0f,help
 pop es
 ret

digits: .ascii "0123456789ABCDEF"
title: .asciz "B E A C O N   R E L A Y"
info: .ascii "WORLD "
world_digits: .ascii "00"
 .asciz "    IPX"
stars: .asciz ".    +         .        .           +     .            +        ."
path: .asciz "LIGHT ROUTE"
number: .ascii "NODE "
local_id: .ascii "0 / "
total: .asciz "0"
left: .asciz ">>>"
right: .asciz "<<<"
islands: .asciz "        \xdc\xdb\xdc         \xdc                     \xdc\xdc         \xdc\xdb\xdb\xdc        \xdc"
coast: .asciz "    \xdc\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdc\xdc\xdc\xdb\xdb\xdb\xdb\xdb\xdb\xdc\xdc              \xdc\xdc\xdb\xdb\xdb\xdb\xdc\xdc\xdc\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdb\xdc\xdc\xdc\xdb\xdb\xdb\xdb\xdc"
help: .asciz "[G] Send light from node 1             [Q] Leave the relay"
ready: .ascii "READY   "
score: .ascii "LAP "
lap_digits: .ascii "0000"
error: .ascii "FAIL 0"
stage: .ascii "A "
line: .zero 16
bound: .byte 0
laps: .word 0
pending: .byte 0
previous: .byte 0
address: .zero 9
node: .byte 0
rx:
 .zero 10
 .word socket
 .zero 22
 .word 1,packet,0,38
tx:
 .zero 10
 .word socket
 .zero 22
 .word 1,header,0,38
packet: .zero 38
header:
 .byte 0xff,0xff,0,38,0,4
 .byte 1,2,3,4
 .zero 5
destination: .byte 0
 .word socket
 .zero 12
 .ascii "BR"
tag: .byte 0
size_tag: .byte 0
recipient: .byte 0
sender: .byte 0
sequence: .word 0
