# Optional DOS resident INT 15h/AH=84h bridge for the virtual game port.
.code16
.global start
start:
 mov $0x3515,%ax
 int $0x21
 mov %bx,old
 mov %es,old+2
 mov $handler,%dx
 mov $0x2515,%ax
 int $0x21
 mov $((end-start+271)/16),%dx
 mov $0x3100,%ax
 int $0x21
handler:
 cmp $0x84,%ah
 jne chain
 cmp $1,%dx
 ja chain
 push %bp
 mov %sp,%bp
 andw $0xfffe,6(%bp)
 pop %bp
 test %dx,%dx
 jnz axes
 push %dx
 mov $0x201,%dx
 in %dx,%al
 and $0xf0,%al
 pop %dx
 xor %ah,%ah
 iret
chain:
 .byte 0xea
old: .long 0
axes:
 push %si
 push %di
 xor %si,%si
 xor %di,%di
 mov $0x201,%dx
 mov $512,%cx
 out %al,%dx
poll:
 in %dx,%al
 test $3,%al
 jz done
 shr %al
 adc $0,%si
 shr %al
 adc $0,%di
 loop poll
 xor %si,%si
 xor %di,%di
done:
 mov %si,%ax
 mov %di,%bx
 xor %cx,%cx
 xor %dx,%dx
 pop %di
 pop %si
 iret
end:
