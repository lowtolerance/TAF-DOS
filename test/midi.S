# Real-mode MPU UART diagnostic, single 440 Hz test signal.
.code16
.intel_syntax noprefix
.global start
start:
 mov dx,0x331
 mov al,0xff
 call ack
 mov al,0x3f
 call ack
 dec dx
 mov al,0x90
 out dx,al
 mov al,69
 out dx,al
 mov al,110
 out dx,al
 xor ah,ah
 int 0x1a
 mov bx,dx
delay:
 hlt
 xor ah,ah
 int 0x1a
 sub dx,bx
 cmp dx,5
 jb delay
 # Running status with an interleaved clock byte and zero-velocity off.
 mov dx,0x330
 mov al,69
 out dx,al
 mov al,0xf8
 out dx,al
 xor al,al
 out dx,al
 mov dx,0x3f8
 mov al,'M'
 out dx,al
 mov ax,0x4c00
 int 0x21
ack:
 out dx,al
 in al,dx
 test al,0xc0
 jnz failed
 dec dx
 in al,dx
 cmp al,0xfe
 jne failed
 inc dx
 in al,dx
 and al,0xc0
 cmp al,0x80
 jne failed
 ret
failed:
 mov dx,0x3f8
 mov al,'?'
 out dx,al
 mov ax,0x4c01
 int 0x21
