# One real-mode COM1 peer per VM. The host supplies only the role key
# (1/2 cable, 3/4 dial/answer) and releases both peers after verification.
.code16
.intel_syntax noprefix
.global start
start:
 cld
 mov dx,0x3fb
 mov al,0x80
 out dx,al
 mov dx,0x3f8
 mov al,3                       # 115200 / 3 = 38400 baud
 out dx,al
 inc dx
 xor al,al
 out dx,al
 mov dx,0x3fb
 mov al,3                       # 8 data bits, no parity, 1 stop
 out dx,al
 mov dx,0x3f9
 xor al,al
 out dx,al                      # Poll, no IRQ4 handler
 mov dx,0x3fc
 mov al,3
 out dx,al                      # DTR and RTS
 mov dx,offset ready
 call print
 xor ax,ax
 int 0x16
 mov [role],al
 cmp al,'3'
 jb online
 mov dx,0x3fe
 in al,dx
 test al,0x80                   # No carrier before answering
 jnz fail
 cmp byte ptr [role],'3'
 je dial
 mov si,offset ring
 call expect
 mov dx,offset answering
 call print
 mov si,offset ata
 jmp command
dial:
 mov dx,offset calling
 call print
 mov si,offset atdt
command:
 lodsb
 call send
 cmp al,13
 jne command
 mov si,offset connect
 call expect
 mov dx,offset connected
 call print
online:
 mov dx,0x3fe
 in al,dx
 test al,0x80
 jz fail
 mov dx,offset carrier
 call print
 test byte ptr [role],1
 jz responder

 # Send all 256 byte values, including NUL, XON/XOFF, EOF and FFh.
 xor bl,bl
ascending:
 mov al,bl
 call send
 inc bl
 jnz ascending
verifyReply:
 dec bl
 call receive
 cmp al,bl
 jne fail
 test bl,bl
 jnz verifyReply
 mov dx,offset replyOK
 jmp done

responder:
 xor bl,bl
verifyRequest:
 call receive
 cmp al,bl
 jne fail
 inc bl
 jnz verifyRequest
descending:
 dec bl
 mov al,bl
 call send
 test bl,bl
 jnz descending
 mov dx,offset requestOK
done:
 call print
 xor ax,ax
 int 0x16
 mov ax,0x4c00
 int 0x21

# Ignore the echoed command and leading CR/LF. Consume the complete
# response including the last LF before either peer reads binary data.
expect:
 mov di,si
 mov cx,96
scan:
 call receive
 cmp al,[si]
 je match
 mov si,di
 loop scan
 jmp fail
match:
 inc si
 cmp byte ptr [si],0
 je found
 loop scan
 jmp fail
found:
 ret

send:
 mov ah,al
 mov dx,0x3fd
 mov bp,180
waitTx:
 in al,dx
 test al,0x20
 jnz transmit
 hlt
 dec bp
 jnz waitTx
 jmp fail
transmit:
 mov dx,0x3f8
 mov al,ah
 out dx,al
 ret
receive:
 mov dx,0x3fd
 mov bp,180
waitRx:
 in al,dx
 test al,1
 jnz read
 hlt
 dec bp
 jnz waitRx
 jmp fail
read:
 mov dx,0x3f8
 in al,dx
 ret
print:
 mov ah,9
 int 0x21
 ret
fail:
 mov ax,0x4c01
 int 0x21

role:       .byte 0
ready:      .ascii "COM1 READY\r\n$"
calling:    .ascii "DIAL 2002\r\n$"
answering:  .ascii "RING / ATA\r\n$"
connected:  .ascii "CONNECT 38400\r\n$"
carrier:    .ascii "DCD HIGH\r\n$"
requestOK:  .ascii "RX 00-FF OK\r\n$"
replyOK:    .ascii "RX FF-00 OK\r\n$"
ring:       .asciz "RING\r\n"
connect:    .asciz "CONNECT 38400\r\n"
atdt:       .ascii "ATDT2002\r"
ata:        .ascii "ATA\r"
