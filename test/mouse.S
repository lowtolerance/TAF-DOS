# as --32 test/mouse.S -o /tmp/mouse.o
# ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start /tmp/mouse.o -o /tmp/mouse.com
# test/mouse.js carries the COM bytes for hosts without GNU binutils.
.code16
.intel_syntax noprefix
.global start

start:
 # Poll v86's auxiliary port directly without a resident mouse driver.
 # Save the 8042 command byte, enable the port and leave IRQ12 masked.
 cli
 mov al,0x20
 out 0x64,al
 in al,0x60
 mov [control],al
 and al,0xdd
 call configure
 mov al,0xf4
 call mouse
 sti
 mov dx,offset ready
 mov ah,9
 int 0x21

 # Capture six raw three-byte packets. Limit the wait to 200 timer wakes.
 mov di,offset packets
 mov cx,200
poll:
 in al,0x64
 and al,0x21
 cmp al,0x21
 je receive
 hlt
 loop poll
 jmp fail
receive:
 in al,0x60
 mov [di],al
 inc di
 cmp di,offset packets+18
 jb poll

 cli
 mov al,0xf5
 call mouse
 mov al,[control]
 call configure
 sti

 # Leave the packet bytes for a host-side assertion after DOS writeback.
 xor cx,cx
 mov dx,offset filename
 mov ah,0x3c
 int 0x21
 jc fail
 mov bx,ax
 mov dx,offset packets
 mov cx,18
 mov ah,0x40
 int 0x21
 jc fail
 cmp ax,cx
 jne fail
 mov ah,0x3e
 int 0x21
 jc fail
 mov ax,0x4c00
 int 0x21

configure:
 mov ah,al
 mov al,0x60
 out 0x64,al
 mov al,ah
 out 0x60,al
 ret

mouse:
 mov ah,al
 mov al,0xd4
 out 0x64,al
 mov al,ah
 out 0x60,al
 in al,0x60
 cmp al,0xfa
 jne fail
 ret
fail:
 sti
 mov ax,0x4c01
 int 0x21

control: .byte 0
ready: .ascii "PS2 READY$"
filename: .asciz "MOUSE.BIN"
packets: .space 18
