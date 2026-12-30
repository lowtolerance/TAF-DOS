# TAFAPI.COM, 386 real mode. INT 2Fh multiplex, signature BX='TA'.
# Chain unrelated requests, including the SHARE installation check.
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x352f
 int 0x21
 mov [old],bx
 mov [old+2],es
 mov dx,offset service
 mov ax,0x252f
 int 0x21
 mov dx,offset end + 15
 shr dx,4
 mov ax,0x3100
 int 0x21

.include "door-api-mux.inc"
