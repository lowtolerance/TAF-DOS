# Original DOS test executable. No Windows program, installer or API.
# Check the command tail, drive mounts, and persistence across new VMs.
# The MZ test wrapper loads the same bytes at PSP:100h as a COM file.
.code16
.intel_syntax noprefix
.global start
start:
 cld
 push ds
 pop es
 mov di,offset setup
 call matches
 je install
 mov dx,offset source
 mov ax,0x3d00
 int 0x21
 jnc fail
 mov di,offset desktop
 call matches
 je ok
 mov di,offset editor
 call matches
 je save
 mov di,offset reopen
 call matches
 jne fail
 mov dx,offset document
 mov ax,0x3d00
 int 0x21
 jc fail
 mov bx,ax
 mov dx,offset buffer
 mov cx,8
 mov ah,0x3f
 int 0x21
 jc fail
 cmp ax,8
 jne fail
 mov si,offset buffer
 mov di,offset message
 mov cx,8
 repe cmpsb
 jne fail
 jmp ok
save:
 mov dx,offset document
 mov si,offset message
 mov cx,8
 call write
 jmp ok
install:
 # Setup should run IN the staging directory, with read-only media.
 mov dx,offset relative
 mov ax,0x3d00
 int 0x21
 jc fail
 mov bx,ax
 mov ah,0x3e
 int 0x21
 mov dx,offset source
 mov ax,0x3d02
 int 0x21
 jnc fail
 mov dx,offset folder
 mov ah,0x39
 int 0x21
 jc fail
 mov dx,offset launcher
 mov si,0x100
 mov cx,offset finish
 sub cx,0x100
 call write
 mov dx,offset placeholder
 mov si,offset message
 mov cx,8
 call write
ok:
 mov ax,0x4c00
 int 0x21
fail:
 mov ax,0x4c09
 int 0x21
matches:
 mov si,0x81
skip:
 lodsb
 cmp al,32
 je skip
 dec si
more:
 cmpsb
 jne retcmp
 cmp byte ptr [si-1],13
 jne more
retcmp: ret
write:
 push cx
 xor cx,cx
 mov ah,0x3c
 int 0x21
 jc fail
 pop cx
 mov bx,ax
 mov dx,si
 mov ah,0x40
 int 0x21
 jc fail
 cmp ax,cx
 jne fail
 mov ah,0x3e
 int 0x21
 jc fail
 ret
source: .asciz "F:\\WINSETUP\\MEDIA.DAT"
relative: .asciz "MEDIA.DAT"
folder: .asciz "C:\\WINDOWS"
launcher: .asciz "C:\\WINDOWS\\WIN.COM"
placeholder: .asciz "C:\\WINDOWS\\NOTEPAD.EXE"
document: .asciz "C:\\D16.TXT"
setup: .ascii "/I\r"
desktop: .ascii "/S\r"
editor: .ascii "/S NOTEPAD.EXE\r"
reopen: .ascii "/S NOTEPAD.EXE C:\\D16.TXT\r"
message: .ascii "TAF-D16!"
buffer: .space 8
finish:
