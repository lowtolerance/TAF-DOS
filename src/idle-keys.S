# TAFIDLE.COM. Sleep in empty INT 16h key checks on a quiet local screen.
# The host decides through port 50Ah. An absent host reads FFh, never sleeps.
# Rebuild with node scripts/door-api-build.mjs
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x3516
 int 0x21
 mov [old],bx
 mov [old+2],es
 # Our resident code does not need the invoking shell environment.
 mov ax,[0x2c]
 test ax,ax
 jz 1f
 mov es,ax
 mov ah,0x49
 int 0x21
 mov word ptr [0x2c],0
1:
 mov dx,offset service
 mov ax,0x2516
 int 0x21
 mov dx,offset end + 15
 shr dx,4
 mov ax,0x3100
 int 0x21
old: .long 0
checks: .byte 0
service:
 cmp ah,1
 je check
 cmp ah,0x11
 je check
 jmp far ptr cs:[old]
check:
 pushf
 call far ptr cs:[old]
 # BP frame: BP IP CS flags. Return the BIOS answer in the caller's ZF.
 push bp
 mov bp,sp
 jnz pressed
 or word ptr [bp+6],0x40
 inc byte ptr cs:[checks]
 test byte ptr cs:[checks],63
 jnz done
 # Never sleep if the caller or the PIC has masked the clock that wakes us.
 test word ptr [bp+6],0x200
 jz done
 push ax
 push dx
 push ds
 in al,0x21
 test al,1
 jnz awake
 mov dx,0x50a
 in al,dx
 cmp al,1
 jne awake
 # A key can arrive after the BIOS check. STI holds interrupts off until HLT.
 mov ax,0x40
 mov ds,ax
 cli
 mov ax,[0x1a]
 cmp ax,[0x1c]
 jne awake
 sti
 hlt
awake:
 pop ds
 pop dx
 pop ax
done:
 pop bp
 iret
pressed:
 and word ptr [bp+6],0xffbf
 mov byte ptr cs:[checks],0
 pop bp
 iret
end:
