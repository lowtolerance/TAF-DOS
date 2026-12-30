# Build in the kit directory with GNU binutils for x86.
# as --32 DEMO.S -o DEMO.O
# ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start DEMO.O -o TAF.COM
.code16
.intel_syntax noprefix
.include "TAF.INC"
.global start

# Each call reuses one output buffer. Read CX bytes only on success.
.macro query function:req,field:req,rows=1
  xor cx,cx
  mov di,offset reply
  mov dx,TAF_MAX_OUT
  taf_call \function
  mov di,offset \field
  mov bp,\rows
  call format
.endm

start:
  cld
  push ds
  pop es
  taf_probe
  jnz offline
  mov si,offset online
  mov di,offset state
  mov cx,7
  rep movsb
offline:
  query TAF_PERMISSIONS,permissions,3
  query TAF_USER,identity
  query TAF_TIME,seconds
  query TAF_NET,network,3
  query TAF_SESSION,session,3

  # Remember the cursor only on a compatible local console. A redirect
  # gets the same printable bytes without any video hardware operations.
  mov ax,0x4400
  mov bx,1
  int 0x21
  jc print
  and dl,0x82
  cmp dl,0x82
  jne print
  mov ah,0x0f
  int 0x10
  cmp ax,0x5003
  jne print
  test bh,bh
  jnz print
  mov ah,3
  int 0x10
  test dl,dl
  jnz print
  cmp dh,24-nrows
  ja print
  mov [top],dh
print:
  mov ah,0x40
  mov bx,1
  mov dx,offset page
  mov cx,endpage-page
  int 0x21
  jc serial
  cmp ax,endpage-page
  jne serial
  cmp byte ptr [top],0xff
  je serial

  # Apply attributes to the rows just printed. DOS keeps the cursor.
  mov al,[top]
  mov bl,160
  mul bl
  add ax,5
  mov di,ax
  mov ax,0xb800
  mov es,ax
  mov si,offset colors
  mov cx,offset nrows
paint:
  push cx
  lodsb
  mov cx,76
pixel:
  mov es:[di],al
  add di,2
  loop pixel
  add di,8
  pop cx
  loop paint

  # COM1 can be a cable or a modem. Mirror only with an explicit /S.
serial:
  cmp byte ptr [0x80],3
  jne done
  cmp word ptr [0x81],0x2f20
  jne done
  mov al,[0x83]
  or al,0x20
  cmp al,'s'
  jne done
  mov si,offset page
  mov cx,endpage-page
next:
  mov bx,0xffff
  mov dx,0x3fd
ready:
  in al,dx
  test al,0x20
  jnz send
  dec bx
  jnz ready
  jmp done
send:
  mov dx,0x3f8
  lodsb
  out dx,al
  loop next
done:
  mov ax,0x4c00
  int 0x21

# Only display bounded text replies. Never send a control character in
# caller data to a console or let a long handle overwrite the next field.
format:
  mov si,offset reply
  test ax,ax
  jnz error
  jcxz empty
  jmp fill
empty:
  mov si,offset none
  mov cx,4
  jmp fill
error:
  mov si,offset denied
  mov cx,6
  cmp ax,TAF_DENIED
  je fill
  mov si,offset unavailable
  mov cx,11
fill:
  mov bx,50
copy:
  lodsb
  cmp al,0x20
  jb invalid
  cmp al,0x7f
  jne put
invalid:
  mov al,'?'
put:
  stosb
  dec cx
  jz endfield
  dec bx
  jnz copy
  dec bp
  jz clip
  add di,80-50
  jmp fill
clip:
  sub di,3
  mov al,'.'
  mov cx,3
  rep stosb
endfield:
  ret

top:         .byte 0xff
online:      .ascii "API 1.0"
unavailable: .ascii "Unavailable"
denied:      .ascii "Denied"
none:        .ascii "None"

# 78 CP437 columns followed by CRLF. The second and third field rows
# continue at the same column when the host returns a long list.
.macro rule left,right
  .ascii "  "
  .byte \left
  .fill 74,1,0xcd
  .byte \right,13,10
.endm
.macro row
0:.ascii "  "
  .byte 0xba
.endm
.macro finish
  .fill 77-(.-0b),1,32
  .byte 0xba,13,10
.endm
.macro spacer
  row
  finish
.endm
.macro field label:req
  .fill 26-(.-0b),1,32
\label:
  finish
.endm
page:
  rule 0xc9,0xbb
  row
  .ascii "  "
  .byte 0xb0,0xb1,0xb2,0xdb
  .ascii "  TAF-DOS   /   CALLER REPORT"
  .fill 58-(.-0b),1,32
  .ascii "INT 2Fh   "
state: .ascii "Offline"
  finish
  rule 0xcc,0xb9
  row
  .ascii "  CALL   SERVICE        READ-ONLY RESPONSE"
  finish
  row
  .ascii "  D601   Permissions"
  field permissions
  spacer
  spacer
  row
  .ascii "  D602   Identity"
  field identity
  row
  .ascii "  D603   Time left (s)"
  field seconds
  rule 0xcc,0xb9
  row
  .ascii "  D611   Network"
  field network
  spacer
  spacer
  row
  .ascii "  D612   Session"
  field session
  spacer
  spacer
  rule 0xcc,0xb9
  row
  .ascii "  TAF SDK   /   No writes or clipboard reads   /   CP437"
  finish
  rule 0xc8,0xbc
endpage:
.set nrows,(endpage-page)/80
colors:
  .byte 0x1b,0x1f,0x1b,0x30,0x0b,0x0b,0x0b,0x0f,0x0e,0x1b
  .byte 0x0a,0x0a,0x0a,0x0b,0x0b,0x0b,0x1b,0x1f,0x1b
.if (.-colors) * 80 != endpage-page
  .error "Check row widths and color table"
.endif
reply: .space TAF_MAX_OUT
