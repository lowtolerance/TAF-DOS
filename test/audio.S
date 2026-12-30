# Build as for src/redirect.S. test/audio.js carries the resulting COM.
# Original diagnostics only. No external samples, drivers or songs.
.code16
.intel_syntax noprefix
.global start
.macro mark byte
 mov dx,0x3f8
 mov al,\byte
 out dx,al
.endm
.macro fm reg, val
 mov dx,0x388
 mov al,\reg
 out dx,al
 inc dx
 mov al,\val
 out dx,al
.endm
.macro dsp byte
 mov al,\byte
 out dx,al
.endm

start:
 # Speaker mode 3, divisor 1193 (~1 kHz).
 mark 'P'
 mov al,0xb6
 out 0x43,al
 mov ax,1193
 out 0x42,al
 mov al,ah
 out 0x42,al
 in al,0x61
 or al,3
 out 0x61,al
 call delay
 in al,0x61
 and al,0xfc
 out 0x61,al
 cmp byte ptr [0x82],'P'
 je done

 # AdLib detection. Timer 1 overflow, check IRQ status, then clear.
 mark 'F'
 fm 4,0x60
 fm 4,0x80
 dec dx
 in al,dx
 test al,0xe0
 jnz failed
 fm 2,0xff
 fm 4,0x21
 dec dx
 mov cx,150
poll:
 in al,dx
 loop poll
 and al,0xe0
 cmp al,0xc0
 jne failed
 fm 4,0x60
 fm 4,0x80

 # Channel zero. Suppress the modulator for an isolated carrier test.
 fm 0x20,0x21
 fm 0x23,0x21
 fm 0x40,0x3f
 fm 0x43,0
 fm 0x60,0xf0
 fm 0x63,0xf0
 fm 0x80,0x0f
 fm 0x83,0x0f
 fm 0xa0,0
 fm 0xb0,0x32
 call delay
 fm 0xb0,0x12
 call delay

 # Sound Blaster reset, direct DAC alternating bytes.
 mark 'D'
 mov dx,0x226
 dsp 1
 dsp 0
 mov dx,0x22a
 in al,dx
 cmp al,0xaa
 jne failed
 mov dx,0x22c
 dsp 0xd1
 mov cx,128
direct:
 .rept 8
 dsp 0x10
 dsp 0x28
 .endr
 .rept 8
 dsp 0x10
 dsp 0xd7
 .endr
 loop direct
 call delay

 # Generate a 2048-byte diagnostic ramp on a 64 KiB physical boundary.
 mark 'S'
 cld
 mov ax,ds
 add ax,0x1080
 and ax,0xf000
 mov es,ax
 xor di,di
 mov cx,2048
pattern:
 mov al,cl
 stosb
 loop pattern
 in al,0x21
 push ax
 or al,0x20
 out 0x21,al
 # DMA channel 1, a 64 KiB auto-init ring. The DSP requests only
 # the 2048 initialized bytes in one non-repeating transfer.
 mov al,5
 out 0x0a,al
 out 0x0c,al
 mov al,0x59
 out 0x0b,al
 mov ax,es
 shl ax,4
 out 2,al
 mov al,ah
 out 2,al
 mov ax,es
 shr ax,12
 out 0x83,al
 mov al,0xff
 out 3,al
 out 3,al
 mov al,1
 out 0x0a,al
 mov dx,0x22c
 dsp 0x41
 dsp 0x2b
 dsp 0x11
 dsp 0x14
 dsp 0xff
 dsp 7
 # Await the actual completion IRQ before acknowledging and exiting.
 mov dx,0x224
 mov al,0x82
 out dx,al
 inc dx
 mov cx,80
wait_irq:
 hlt
 in al,dx
 test al,1
 jnz complete
 loop wait_irq
 pop ax
 out 0x21,al
 jmp failed
complete:
 mov dx,0x22e
 in al,dx
 pop ax
 out 0x21,al
 call delay

done:
 mark '!'
 mov ax,0x4c00
 int 0x21
failed:
 mark '?'
 mov ax,0x4c01
 int 0x21
delay:
 xor ah,ah
 int 0x1a
 mov bx,dx
again:
 hlt
 xor ah,ah
 int 0x1a
 sub dx,bx
 cmp dx,5
 jb again
 ret
