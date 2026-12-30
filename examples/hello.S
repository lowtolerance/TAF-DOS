# GNU as --32 hello.S -o hello.o
# ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start hello.o -o HELLO.COM
.code16
.intel_syntax noprefix
.global start
start:
 mov bx,0x4154
 mov ax,0xd600
 int 0x2f
 cmp ax,0xd6ff
 jne unavailable
 cmp cx,0x0100
 jne unavailable
 # Identity takes no input. ES:DI receives up to DX bytes.
 mov ax,0xd602
 xor cx,cx
 mov di,offset buffer
 mov dx,128
 int 0x2f
 test ax,ax
 jnz unavailable
 mov si,offset buffer
 jmp print
unavailable:
 mov si,offset fallback
 mov cx,buffer-fallback
print:
 jcxz done
 mov dx,0x3fd
wait:
 in al,dx
 test al,0x20
 jz wait
 mov dx,0x3f8
 lodsb
 out dx,al
 loop print
done:
 mov ax,0x4c00
 int 0x21
fallback: .ascii "Identity unavailable"
buffer: .space 128
