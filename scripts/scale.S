# Disposable serial door for scale.js. Assemble with the commands in docs/scale.md.
.code16
.intel_syntax noprefix
.global start
start:
    cld
    mov dx, offset identity
    mov ax, 0x3d00
    int 0x21
    jc fail
    mov bx, ax
    mov dx, offset token
    mov cx, 8
    mov ah, 0x3f
    int 0x21
    jc fail
    cmp ax, 8
    jne fail
    mov ah, 0x3e
    int 0x21
    jc fail
    mov dx, 0x3fb
    mov al, 3
    out dx, al
    mov si, offset token
    mov cx, 8
    mov dx, 0x3f8
send:
    lodsb
    out dx, al
    loop send
poll:
    mov dx, 0x3fe
    in al, dx
    test al, 0x80
    jz dropped
    dec dx
    in al, dx
    test al, 1
    jz poll
    mov dx, 0x3f8
    in al, dx
    out dx, al
    jmp poll
dropped:
    mov dx, offset saved
    xor cx, cx
    mov ah, 0x3c
    int 0x21
    jc fail
    mov bx, ax
    mov dx, offset token
    mov cx, 8
    mov ah, 0x40
    int 0x21
    jc fail
    cmp ax, 8
    jne fail
    mov ah, 0x3e
    int 0x21
    jc fail
    mov ax, 0x4c00
    int 0x21
fail:
    mov ax, 0x4c01
    int 0x21
identity: .asciz "D:\\IDENT.BIN"
saved: .asciz "C:\\SAVED.BIN"
token: .space 8
