# A FreeDOS program run on two machines on network 01:02:03:04.
# COM1 reports progress only. All packet data travels through the IPX driver.
.code16
.intel_syntax noprefix
.global start
start:
 mov ax,0x7a00
 int 0x2f
 cmp al,0xff
 je installed
 mov al,'N'
 jmp report
installed:
 mov [entry],di
 mov [entry+2],es
 push ds
 pop es

 # Verify both interrupt and far-call entry points. Use a different
 # socket on each end so reflected broadcasts cannot satisfy a listen.
 mov si,offset address
 mov bx,8
 int 0x7a
 cmp dword ptr [address],0x04030201
 jne fail
 cmp dword ptr [address+4],0
 jne fail
 cmp byte ptr [address+8],0
 jne fail
 mov dx,0x2345
 cmp byte ptr [address+9],1
 je bind
 cmp byte ptr [address+9],2
 jne fail
 mov dx,0x2445
bind:
 mov [rx+10],dx
 mov [tx+10],dx
 xor ax,ax
 xor bx,bx
 call far ptr cs:[entry]
 test al,al
 jnz fail
 cmp [rx+10],dx
 jne fail

 mov byte ptr [stage],'2'
 mov [rx+6],ds
 mov [rx+38],ds
 mov [rx+44],ds
 mov [tx+38],ds
 mov [tx+44],ds
 mov si,offset rx
 mov bx,4
 call far ptr cs:[entry]
 test al,al
 jnz fail
 cmp byte ptr [rx+8],0
 je fail
 mov dx,0x3f8
 mov al,'R'
 out dx,al

 cmp byte ptr [address+9],2
 je receive
 # Node 1 sends only after both guests have posted their receive ECB.
 call wait_host
 mov byte ptr [stage],'3'
 call transmit

receive:
 mov byte ptr [stage],'4'
wait_packet:
 sti
 hlt
 mov bx,0x0a
 call far ptr cs:[entry]
 cmp byte ptr [rx+8],0
 jne wait_packet
 cmp byte ptr [rx+9],0
 jne fail
 cmp byte ptr [callback],1
 jne fail
 cmp word ptr [in_header+2],0x2300
 jne fail
 cmp byte ptr [in_header+5],4
 jne fail
 cmp dword ptr [in_header+6],0x04030201
 jne fail
 mov ax,[rx+10]
 cmp [in_header+16],ax
 jne fail
 cmp dword ptr [in_header+18],0x04030201
 jne fail
 cmp dword ptr [in_header+22],0
 jne fail
 cmp byte ptr [in_header+26],0
 jne fail
 mov si,offset in_header+22
 mov di,offset rx+28
 mov cx,6
 cld
 repe cmpsb
 jne fail
 cmp dword ptr [in_data],0x7fffdb00
 jne fail

 cmp byte ptr [address+9],2
 je answer
 # Node 1 received node 2's directed response.
 mov byte ptr [stage],'5'
 cmp word ptr [in_header+28],0x2445
 jne fail
 cmp byte ptr [in_header+27],2
 jne fail
 cmp dword ptr [in_header+10],0
 jne fail
 cmp word ptr [in_header+14],0x0100
 jne fail
 cmp byte ptr [in_data+4],'A'
 jne fail
 jmp close

answer:
 # Reply using the received source and the driver's local-target lookup.
 mov byte ptr [stage],'6'
 cmp word ptr [in_header+28],0x2345
 jne fail
 cmp byte ptr [in_header+27],1
 jne fail
 cmp dword ptr [in_header+10],-1
 jne fail
 cmp word ptr [in_header+14],-1
 jne fail
 cmp byte ptr [in_data+4],'Q'
 jne fail
 mov si,offset in_header+18
 mov di,offset out_header+6
 mov cx,12
 rep movsb
 mov byte ptr [out_data+4],'A'
 mov bx,2
 mov si,offset out_header+6
 mov di,offset tx+28
 call far ptr cs:[entry]
 test al,al
 jnz fail
 cmp dword ptr [tx+28],0
 jne fail
 cmp word ptr [tx+32],0x0100
 jne fail
 call transmit
 # Do not exit before node 1 acknowledges receipt.
 call wait_host
close:
 mov dx,[rx+10]
 mov bx,1
 call far ptr cs:[entry]
 mov al,'K'
 jmp report

transmit:
 mov si,offset tx
 mov bx,3
 call far ptr cs:[entry]
 test al,al
 jnz fail
wait_sent:
 cmp byte ptr [tx+8],0
 je sent
 mov bx,0x0a
 call far ptr cs:[entry]
 jmp wait_sent
sent:
 cmp byte ptr [tx+9],0
 jne fail
 ret
wait_host:
 mov dx,0x3fd
poll:
 sti
 hlt
 in al,dx
 test al,1
 jz poll
 mov dx,0x3f8
 in al,dx
 cmp al,'G'
 jne fail
 ret

# Listen ESR. Avoid DOS calls or relying on the application's DS.
esr:
 cmp al,0xff
 jne bad_callback
 cmp si,offset rx
 jne bad_callback
 push ax
 mov ax,es
 cmp ax,cs:[rx+6]
 pop ax
 jne bad_callback
 inc byte ptr cs:[callback]
 retf
bad_callback:
 mov byte ptr cs:[callback],0xff
 retf
fail:
 mov al,[stage]
report:
 mov dx,0x3f8
 out dx,al
 mov ax,0x4c00
 int 0x21

stage: .byte '1'
callback: .byte 0
entry: .long 0
address: .zero 10
rx:
 .long 0
 .word esr,0
 .byte 0,0xff
 .word 0
 .zero 22
 .word 2
 .word in_header,0,30
 .word in_data,0,5
tx:
 .zero 8
 .byte 0,0xff
 .word 0
 .zero 16
 .fill 6,1,0xff
 .word 2
 .word out_header,0,30
 .word out_data,0,5
in_header: .zero 30
in_data: .zero 5
out_header:
 .byte 0xff,0xff,0,35,0,4
 .byte 1,2,3,4
 .fill 6,1,0xff
 .byte 0x45,0x24
 .fill 12,1,0xaa
out_data: .byte 0,0xdb,0xff,0x7f,'Q'
