# A standalone FreeDOS hardware check. No Windows code, media or drivers.
.code16
.intel_syntax noprefix
.global start
start:
 cld
 mov ax,0x4300
 int 0x2f
 cmp al,0x80
 jne fail
 mov ax,0x4310
 int 0x2f
 mov [xms],bx
 mov [xms+2],es
 mov ah,9                       # Allocate 1 MiB through the DOS XMS manager.
 mov dx,1024
 call far ptr cs:[xms]
 cmp ax,1
 jne fail
 mov [handle],dx
 mov [send+10],dx
 mov [recv+4],dx
 mov [send+8],ds
 mov [recv+14],ds
 mov si,offset send
 mov ah,11
 call far ptr cs:[xms]
 cmp ax,1
 jne release_bad
 mov si,offset recv
 mov ah,11
 call far ptr cs:[xms]
 cmp ax,1
 jne release_bad
 cmp dword ptr [received],0x31464154
 jne release_bad
 call release
 cmp ax,1
 jne fail
 call switch_modes
 mov ax,3
 int 0x10
 mov dx,offset ready
 mov ah,9
 int 0x21
wait_enter:
 xor ah,ah
 int 0x16
 cmp al,13
 jne wait_enter
 call picture
 call read_input
 mov ax,3
 int 0x10
 mov dx,offset returned
 mov ah,9
 int 0x21
 mov ax,0x4c00
 int 0x21

release:
 mov dx,[handle]
 mov ah,10
 call far ptr cs:[xms]
 ret
release_bad:
 call release
fail:
 sti
 mov ax,3
 int 0x10
 mov dx,offset error
 mov ah,9
 int 0x21
 # A failed command does not flush a final frame. Wait for acknowledgement
 # so an operator or the negative control actually sees the error.
 xor ah,ah
 int 0x16
 mov ax,0x4c01
 int 0x21

# Private guest GDT with one 16-bit code selector. No calls, stack
# accesses, data segment reloads or interrupts during the short mode change.
switch_modes:
 mov eax,cr0
 test al,1
 jnz fail
 mov [back_segment],cs
 xor eax,eax
 mov ax,cs
 shl eax,4
 mov [descriptor+2],ax
 mov edx,eax
 shr edx,16
 mov [descriptor+4],dl
 add eax,offset gdt
 mov [target+2],eax
 cli
 sgdt [old]
 lgdt [target]
 mov eax,cr0
 or al,1
 mov cr0,eax
 ljmp 8,protected
protected:
 mov edx,cr0
 mov bx,cs
 and al,0xfe
 mov cr0,eax
 .byte 0xea
 .word real
back_segment: .word 0
real:
 lgdt [old]
 sti
 test dl,1
 jz fail
 cmp bx,8
 jne fail
 ret

# The scene uses planar VGA write mode 2. One byte paints eight pixels.
.macro block x,y,width,height,color
 mov di,(\y)*80+(\x)
 mov bx,\height
 mov si,\width
 mov al,\color
 call fill
.endm
fill:
 mov cx,si
 rep stosb
 add di,80
 sub di,si
 dec bx
 jnz fill
 ret
picture:
 mov ax,0x12
 int 0x10
 mov ax,0xa000
 mov es,ax
 mov dx,0x3ce
 mov ax,0x0205
 out dx,ax
 cld
 # Dusk behind an amber stepped disc.
 block 0,0,80,136,1
 block 0,136,80,67,5
 block 0,203,80,42,13
 block 0,245,80,28,12
 block 34,58,12,8,15
 block 31,66,18,18,15
 block 29,84,22,24,14
 block 28,108,24,27,14
 block 27,135,26,24,14
 block 27,163,26,21,6
 block 28,191,24,15,6
 block 29,215,22,12,6
 block 32,236,16,8,6
 # Meteor trails and scattered stars.
 mov bx,offset stars
star:
 mov di,[bx]
 mov al,15
 mov es:[di],al
 mov es:[di+80],al
 add bx,2
 cmp bx,offset star_end
 jb star
 block 7,97,6,3,9
 block 13,97,3,3,11
 block 16,97,1,3,15
 block 57,124,7,3,9
 block 64,124,2,3,15
 # Each silhouette is a strip of vertical bars ending at the water.
 mov si,offset ridge
 mov di,80*273
ridge_column:
 movzx bx,byte ptr [si]
 inc si
 mov al,9
 call rise
 movzx bx,byte ptr [si]
 inc si
 mov al,0
 call rise
 inc di
 cmp si,offset ridge_end
 jb ridge_column
 # Reflected light across water.
 block 0,273,80,66,3
 block 0,339,80,74,1
 block 0,413,80,67,0
 block 0,273,80,3,11
 block 29,276,23,4,15
 block 34,283,14,6,14
 block 25,293,18,5,14
 block 40,304,12,6,6
 block 34,317,13,5,6
 block 30,332,7,5,13
 block 39,350,9,4,13
 block 34,371,6,5,5
 block 45,398,7,4,5
 block 6,298,5,3,11
 block 17,321,8,3,9
 block 59,307,9,3,11
 block 51,369,15,3,9
 block 13,355,11,3,3
 # Two foreground radio towers, lit against the sky.
 block 17,166,3,189,0
 block 16,226,5,132,0
 block 15,328,7,35,0
 block 18,118,1,52,0
 block 18,111,1,7,12
 block 14,194,9,8,0
 block 17,204,3,11,11
 block 18,204,1,11,15
 block 17,270,1,12,14
 block 19,299,1,12,14
 block 62,226,2,107,0
 block 61,261,4,77,0
 block 63,196,1,33,0
 block 63,192,1,5,12
 block 62,242,2,8,14
 # Arm the auxiliary port before publishing the completed frame.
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
 # End with a 16-color test strip. The last white pixel marks completion.
 xor ax,ax
 mov di,80*448
swatch:
 push di
 mov bx,32
 mov si,5
 call fill
 pop di
 add di,5
 inc al
 cmp al,16
 jb swatch
 ret
rise:
 push di
rise_row:
 sub di,80
 mov es:[di],al
 dec bx
 jnz rise_row
 pop di
 ret

# Read the PS/2 port directly. Leave IRQ1 alone for the BIOS keyboard.
# Enter always exits. A matching move, left press and release are optional.
read_input:
 mov si,offset expect
poll:
 in al,0x64
 and al,0x21
 cmp al,0x21
 jne keyboard
 in al,0x60
 cmp si,offset expect_end
 je poll
 cmp al,[si]
 jne mismatch
 inc si
 cmp si,offset expect_end
 jne poll
 block 0,0,3,24,10
 mov si,offset expect_end
 jmp poll
mismatch:
 mov si,offset expect
 jmp poll
keyboard:
 mov ah,1
 int 0x16
 jz pause
 xor ah,ah
 int 0x16
 cmp al,13
 jne poll
 cli
 mov al,0xf5
 call mouse
 mov al,[control]
 call configure
 sti
 ret
pause:
 sti
 hlt
 jmp poll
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

xms: .long 0
handle: .word 0
sent: .long 0x31464154
received: .long 0
send:
 .long 4
 .word 0,sent,0
 .word 0
 .long 1048572
recv:
 .long 4
 .word 0
 .long 1048572
 .word 0,received,0
gdt: .quad 0
descriptor: .word 0xffff,0,0x9a00,0
target: .word 15
 .long 0
old: .space 6
control: .byte 0
expect: .byte 0x08,12,0,0x28,0,244,0x09,0,0,0x08,0,0
expect_end:
ready: .ascii "D16 XMS OK  /  1 MiB allocated and released, 4-byte copy verified\r\n16-bit protected mode round trip OK\r\nEnter for 640 x 480 VGA. Mouse check in the picture:\r\nF11, Right, Down, Enter for a green square. F11 then Enter exits.$"
returned: .ascii "D16 BACK IN DOS$"
error: .ascii "D16 PROBE FAILED. Press a key to exit.$"
stars:
 .word 25*80+6,82*80+24,44*80+47,102*80+54,17*80+14,57*80+17
 .word 38*80+68,67*80+57,19*80+75,42*80+34,72*80+12,115*80+8
star_end:
ridge:
 .byte 72,31,78,37,82,48,72,52,61,57,58,62,68,71,77,77,86,65,99,60
 .byte 109,50,115,37,105,31,93,34,86,40,77,47,68,51,62,55,56,63,63,73
 .byte 71,78,80,67,73,65,67,60,56,54,46,53,41,44,40,39,37,36,30,32
 .byte 25,28,25,23,19,18,16,15,13,11,11,10,9,7,8,5,4,3,2,1
 .byte 6,3,6,5,7,8,10,11,13,15,18,20,22,25,27,30,36,37,46,40
 .byte 52,42,60,46,69,41,75,35,88,26,101,29,113,31,125,40,133,46,126,53
 .byte 108,57,98,66,93,76,86,71,76,64,69,54,65,45,60,38,54,31,59,35
 .byte 65,37,70,45,76,47,81,54,86,60,96,66,104,75,98,79,90,83,94,78
ridge_end:
