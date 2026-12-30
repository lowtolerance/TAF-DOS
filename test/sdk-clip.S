# Private scratchpad round trip. Return one test marker over COM1.
.code16
.intel_syntax noprefix
.include "TAF.INC"
.global start
start:
  cld
  push ds
  pop es
  mov si,offset text
  mov cx,3
  xor dx,dx
  taf_call TAF_CLIP_SET
  jnz failed
  xor cx,cx
  mov di,offset result
  mov dx,2
  taf_call TAF_CLIP_GET
  cmp ax,TAF_TOO_SMALL
  jne failed
  test cx,cx
  jnz failed
  mov dx,3
  taf_call TAF_CLIP_GET
  jnz failed
  cmp cx,3
  jne failed
  mov si,offset text
  repe cmpsb
  jne failed
  mov dx,0x3f8
  mov al,'K'
  out dx,al
  mov ax,0x4c00
  int 0x21
failed:
  mov ax,0x4c01
  int 0x21
text: .byte 'x',0x82,0xdb
result: .space 3
