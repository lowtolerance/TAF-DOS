# TAF-DOS multiplex API. GNU as, .code16, Intel syntax, 386 real mode.
# taf_probe preserves registers and sets ZF on a v1.0 match.
# taf_call checks for installation and sets ZF on success.
#   DS:SI + CX input    ES:DI + DX output    AX status    CX bytes returned
# Neither input nor output needs a terminator. A zero length ignores its pointer.
.equ TAF_SIGNATURE, 0x4154
.equ TAF_VERSION,   0x0100
.equ TAF_MAX_IN,    8196
.equ TAF_MAX_OUT,   1024

.equ TAF_PERMISSIONS,  0xd601
.equ TAF_IDENTITY,     0xd602
.equ TAF_TIME,         0xd603
.equ TAF_ONLINE,       0xd604
.equ TAF_SEND,         0xd605
.equ TAF_RECEIVE,      0xd606
.equ TAF_GET,          0xd607
.equ TAF_PUT,          0xd608
.equ TAF_NOTIFY,       0xd609
.equ TAF_SCORE,        0xd60a
.equ TAF_LEADER,       0xd60b
.equ TAF_AWARD,        0xd60c
.equ TAF_ACHIEVEMENTS, 0xd60d
.equ TAF_BITMAP,       0xd60e
.equ TAF_AUDIO,        0xd60f
.equ TAF_LINK,         0xd610
.equ TAF_NET,          0xd611
.equ TAF_SESSION,      0xd612
.equ TAF_CLIP_GET,     0xd613
.equ TAF_CLIP_SET,     0xd614

.equ TAF_VIDEO,     TAF_BITMAP
.equ TAF_USER,      TAF_IDENTITY
.equ TAF_CHAT,      TAF_SEND
.equ TAF_FILES,     TAF_GET
.equ TAF_CLIPBOARD, TAF_CLIP_GET

.equ TAF_OK,          0
.equ TAF_UNKNOWN,     1
.equ TAF_DENIED,      2
.equ TAF_INVALID,     3
.equ TAF_TOO_SMALL,   4
.equ TAF_UNAVAILABLE, 5
.equ TAF_LIMIT,       6
.equ TAF_FAILED,      7

.macro taf_probe
  push ds
  push es
  pushad
  mov ax,0xd600
  mov bx,TAF_SIGNATURE
  int 0x2f
  cmp ax,0xd6ff
  jne .Lprobed\@
  cmp cx,TAF_VERSION
.Lprobed\@:
  popad
  pop es
  pop ds
.endm

.macro taf_call op:req
  .if (\op < TAF_PERMISSIONS) || (\op > TAF_CLIP_SET)
    .error "Unknown TAF function"
  .endif
  taf_probe
  mov ax,TAF_UNAVAILABLE
  jne .Lerror\@
  push bx
  mov bx,TAF_SIGNATURE
  mov ax,\op
  int 0x2f
  pop bx
  cmp cx,dx
  jbe .Lstatus\@
  mov ax,TAF_FAILED
.Lstatus\@:
  test ax,ax
  jz .Ldone\@
.Lerror\@:
  mov cx,0
  test ax,ax
.Ldone\@:
.endm
