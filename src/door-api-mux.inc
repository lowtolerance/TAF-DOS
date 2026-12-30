# Shared by TAFAPI.COM and TAF.SYS. INT 2Fh chains to the saved far vector.
old: .long 0
service:
 pushf
 cmp ah,0xd6
 jne chain
 cmp bx,0x4154
 jne chain
 test al,al
 jnz request
 popf
 mov ax,0xd6ff
 mov cx,0x0100
 iret
chain:
 popf
 jmp far ptr cs:[old]
request:
 popf
 push ds
 push es
 pushad
 # The private port receives the physical address of the saved registers.
 mov ax,ss
 movzx eax,ax
 shl eax,4
 movzx edx,sp
 add eax,edx
 mov dx,0x508
 out dx,eax
 popad
 pop es
 pop ds
 iret
end:
