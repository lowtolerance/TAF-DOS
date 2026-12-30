# TAFRO.COM. Reject ordinary file and directory mutations on drive F before
# DOS caches them. The host IDE guard is independent of this guest service.
.code16
.intel_syntax noprefix
.global start
start:
 mov ah,0x36
 mov dl,6
 int 0x21
 cmp ax,0xffff
 je fail
 mov ax,0x3521
 int 0x21
 mov [old],bx
 mov [old+2],es
 mov dx,offset service
 mov ax,0x2521
 int 0x21
 mov dx,offset end + 15
 shr dx,4
 mov ax,0x3100
 int 0x21
fail:
 mov ax,0x4c01
 int 0x21
old: .long 0
service:
 pushf
 push ax
 push bx
 push ds
 mov bx,dx
 cmp ah,0x39
 je check
 cmp ah,0x3a
 je check
 cmp ah,0x3c
 je check
 cmp ah,0x3d
 jne 1f
 test al,7
 jz pass
 jmp check
1:
 cmp ah,0x41
 je check
 cmp ax,0x4301
 je check
 cmp ah,0x56
 je rename
 cmp ah,0x5a
 je check
 cmp ah,0x5b
 je check
 cmp ax,0x6c00
 je extended
 cmp ah,0x13
 je fcb
 cmp ah,0x15
 je fcb
 cmp ah,0x16
 je fcb
 cmp ah,0x17
 je fcb
 cmp ah,0x22
 je fcb
 cmp ah,0x28
 je fcb
pass:
 pop ds
 pop bx
 pop ax
 popf
 jmp far ptr cs:[old]
extended:
 mov bx,sp
 test word ptr ss:[bx+2],7
 jnz 1f
 # Opening an existing file read-only must not request create or truncate.
 cmp dx,1
 je pass
1:
 mov bx,si
 jmp check
rename:
 call resource
 je denied
 push es
 pop ds
 mov bx,di
check:
 call resource
 jne pass
denied:
 pop ds
 pop bx
 pop ax
 popf
 mov ax,5
 push bp
 mov bp,sp
 or word ptr [bp+6],1
 pop bp
 iret
fcb:
 cmp byte ptr [bx],0xff
 jne 1f
 add bx,7
1:
 mov al,[bx]
 test al,al
 jz 2f
 cmp al,6
 jmp 3f
2:
 call current
3:
 jne pass
 pop ds
 pop bx
 pop ax
 popf
 mov al,0xff
 iret
resource:
 cmp byte ptr [bx+1],':'
 jne 1f
 mov al,[bx]
 or al,0x20
 cmp al,'f'
 jne 4f
 add bx,2
 jmp 2f
1:
 call current
 jne 4f
2:
 # DOS device output remains valid even when the default drive is F.
 cmp byte ptr [bx],0x5c
 jne 3f
 inc bx
3:
 push eax
 mov eax,[bx]
 or eax,0x00202020
 cmp eax,0x006e6f63 # CON
 je allow
 cmp eax,0x006c756e # NUL
 je allow
 cmp eax,0x00787561 # AUX
 je allow
 cmp eax,0x006e7270 # PRN
 je allow
 cmp eax,0x316d6f63 # COM1
 je serial
 cmp eax,0x326d6f63 # COM2
 jne refuse
serial:
 cmp byte ptr [bx+4],0
 je allow
refuse:
 pop eax
 xor al,al
 ret
allow:
 pop eax
 or al,1
4:
 ret
current:
 mov ah,0x19
 pushf
 call far ptr cs:[old]
 cmp al,5
 ret
end:
