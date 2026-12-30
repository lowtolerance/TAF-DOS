# Real-mode DOS launcher. desktop.js appends a CP437 page followed by a
# count and 128-byte records (row, hotkey, directory, program, DOS tail).
.code16
.global start
.set items, page+4001
.set count, page+4000
start:
    mov $0x3000, %sp
    mov $0x300, %bx
    mov $0x4a, %ah
    int $0x21
    jc fatal
    mov %ds, params+4
    mov %ds, params+8
    mov %ds, params+12
menu:
    call clear
    mov $0x0100, %ax
    mov $0x2000, %cx
    int $0x10
    mov $3, %dl
    mov $0x36, %ah
    int $0x21
    cmp $-1, %ax
    je redraw
    # Fixed geometry FAT16, each cluster on C is 2 KiB.
    mov %bx, %ax
    shl $1, %ax
    mov $10, %bx
    mov $page+18*160+58*2, %di
    mov $5, %cx
digits:
    xor %dx, %dx
    div %bx
    add $48, %dl
    mov %dl, (%di)
    sub $2, %di
    loop digits
redraw:
    cld
    mov $0xb800, %ax
    mov %ax, %es
    mov $page, %si
    xor %di, %di
    mov $2000, %cx
    rep movsw
    call record
    mov (%si), %dh
    mov $3, %dl
    xor %bh, %bh
    mov $2, %ah
    int $0x10
    # The selected row sets both the highlight and narrow-screen focus.
    call record
    movzbl (%si), %edi
    imul $160, %di, %di
    add $6, %di
    movb $16, %es:(%di)
    inc %di
    mov $34, %cx
bar:
    movb $0x3f, %es:(%di)
    add $2, %di
    loop bar
input:
    xor %ah, %ah
    int $0x16
    cmp $13, %al
    je launch
    # With Num Lock, the keypad delivers digits with navigation scan codes.
    test %al, %al
    jz navigation
    cmp $0xe0, %al
    jne printable
navigation:
    cmp $0x48, %ah
    je up
    cmp $0x50, %ah
    je down
    cmp $0x47, %ah
    je home
    cmp $0x4f, %ah
    je end
    jmp input
printable:
    cmp $'a', %al
    jb find
    sub $32, %al
find:
    xor %bx, %bx
    mov $items, %si
again:
    cmp 1(%si), %al
    je match
    inc %bl
    add $128, %si
    cmp count, %bl
    jb again
    jmp input
home:
    movb $0, selected
    jmp redraw
up:
    cmpb $0, selected
    je end
    decb selected
    jmp redraw
end:
    mov count, %al
    dec %al
    mov %al, selected
    jmp redraw
down:
    incb selected
    mov selected, %al
    cmp count, %al
    jae home
    jmp redraw
match:
    mov %bl, selected
launch:
    call clear
    call record
    cmpb $'Q', 1(%si)
    je quit
    cmpb $'C', 1(%si)
    jne child
    mov $note, %dx
    mov $9, %ah
    int $0x21
child:
    call record
    lea 2(%si), %dx
    mov $0x3b, %ah
    int $0x21
    jc missing
    call record
    # FreeCOM may successfully start even when the requested batch file
    # is gone. Check the actual leaf on C: before handing it to the shell.
    cmpb $0, 100(%si)
    je execute
    lea 100(%si), %dx
    mov $0x4300, %ax
    int $0x21
    jc missing
    test $0x10, %cl
    jnz missing
    call record
execute:
    lea 79(%si), %ax
    mov %ax, params+2
    lea 64(%si), %dx
    push %ds
    pop %es
    mov $params, %bx
    mov $0x4b00, %ax
    int $0x21
    push %cs
    pop %ds
    jc missing
    mov $0x4d, %ah
    int $0x21
    test %ax, %ax
    jz menu
    call clear
    mov $failed, %dx
    jmp message
missing:
    mov $unavailable, %dx
message:
    mov $9, %ah
    int $0x21
    xor %ah, %ah
    int $0x16
    jmp menu
quit:
    mov $0x4c00, %ax
    int $0x21
fatal:
    mov $0x4c01, %ax
    int $0x21
clear:
    cld
    mov $3, %ax
    int $0x10
    mov $2, %dl
    mov $0x0e, %ah
    int $0x21
    mov $root, %dx
    mov $0x3b, %ah
    int $0x21
    ret
record:
    xor %ax, %ax
    mov selected, %al
    shl $7, %ax
    mov $items, %si
    add %ax, %si
    ret
selected: .byte 0
params: .word 0,0,0,0x5c,0,0x6c,0
root: .asciz "\\"
note: .ascii "TAF-DOS  /  Command prompt\r\nType EXIT to return. Your files are on C:\\\r\n\r\n$"
unavailable: .ascii "Unable to open this program. Check the file on C: and press a key.\r\n$"
failed: .ascii "The program returned an error. Press a key for the desktop.\r\n$"
page:
