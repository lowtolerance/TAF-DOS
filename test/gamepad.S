# Poll the virtual game port using IN and OUT, without BIOS or a joystick TSR.
.code16
.global start
start:
 mov $9,%ah
 mov $msg,%dx
 int $0x21
 xor %ax,%ax
 int $0x16
 mov $0x201,%dx
 in %dx,%al
 and $0xf0,%al
 cmp $0xa0,%al
 jne fail
 out %al,%dx
 xor %cx,%cx
sample:
 in %dx,%al
 and $3,%al
 cmp $2,%al
 je success
 cmp $3,%al
 jne fail
 loop sample
 jmp fail
success:
 in %dx,%al
 test $2,%al
 loopnz success
 jnz fail
 mov $0x4c00,%ax
 int $0x21
fail:
 mov $0x4c01,%ax
 int $0x21
msg:
 .ascii "PAD READY$"
