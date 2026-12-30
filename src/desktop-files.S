# FILES.COM runs inside the guest. INT 21h sees only the DOS guest disks.
# We select C: explicitly and pass only checked 8.3 leaf names to operations.
.code16
.global start
# Reserve 16 KiB including the PSP, data, 4 KiB copy buffer and stack.
start:
 mov $0x4000,%sp
 mov $0x400,%bx
 mov $0x4a,%ah
 int $0x21
 jc quit
 call init
root:
 mov $slash,%dx
 mov $0x3b,%ah
 int $0x21
 jc quit
top:
 movw $0,selected
 jmp scan
quit:
 # DOS keeps the current directory after a child exits. Give the parent
 # launcher a predictable C:\ even after leaving from a nested directory.
 mov $2,%dl
 mov $0x0e,%ah
 int $0x21
 mov $slash,%dx
 mov $0x3b,%ah
 int $0x21
 mov $3,%ax
 int $0x10
 mov $0x4c00,%ax
 int $0x21

init:
 cld
 mov $3,%ax
 int $0x10
 mov $2,%dl
 mov $0x0e,%ah
 int $0x21
 mov $dta,%dx
 mov $0x1a,%ah
 int $0x21
 ret

# Only 16 records are cached. Large directories use another DOS search on
# page changes rather than truncating the listing or overflowing a buffer.
scan:
 push %ds
 pop %es
 mov selected,%ax
 and $0xfff0,%ax
 mov %ax,base
 movw $0,total
 mov $0x10,%cx
 mov $wild,%dx
 mov $0x4e,%ah
 int $0x21
 jc scanned
found:
 cmpb $'.',dta+30
 je next
 mov total,%ax
 incw total
 sub base,%ax
 cmp $16,%ax
 jae next
 shl $5,%ax
 add $rows,%ax
 mov %ax,%di
 mov $dta+21,%si
 mov $22,%cx
 rep movsb
 movb $0,-1(%di)
next:
 mov $0x4f,%ah
 int $0x21
 jnc found
scanned:
 cmp $18,%ax
 je scanOK
 cmp $2,%ax
 jne failed
scanOK:
 mov total,%ax
 test %ax,%ax
 jz clearSelection
 dec %ax
 cmp %ax,selected
 jbe draw
 mov %ax,selected
 and $0xfff0,%ax
 cmp base,%ax
 jne scan
 jmp draw
clearSelection:
 movw $0,selected
 movw $0,base

# Screen routines use VGA text memory. The host handles CP437 and colors.
.macro at row,col,label,attr
 mov $(160*\row+2*\col),%di
 mov $\label,%si
 mov $\attr,%ah
 call puts
.endm
.macro bar row,attr
 mov $(160*\row),%di
 mov $(256*\attr+32),%ax
 mov $80,%cx
 rep stosw
.endm
draw:
 call header
 at 0,2,title,0x30
 at 0,53,sub,0x30
 at 1,2,drive,0x1f
 mov $path,%si
 mov $3,%dl
 mov $0x47,%ah
 int $0x21
 jc failed
 mov $path,%si
 mov $0x1f,%ah
 call puts
 bar 2,0x17
 at 2,3,columns,0x1b
 at 2,42,tools,0x1b
 at 4,43,enterHint,0x1f
 at 6,43,backHint,0x1f
 at 8,43,pageHint,0x1f
 at 10,43,viewHint,0x1f
 at 12,43,dirHint,0x1f
 at 14,43,copyHint,0x1f
 at 16,43,renameHint,0x1f
 at 18,43,deleteHint,0x1f
 bar 20,0x30
 at 20,2,keys,0x30
 at 22,2,more,0x1f
 at 23,2,tip,0x1b
 bar 24,0x70
 at 24,2,exitHint,0x70
 cmpw $0,total
 je countItems
 movzwl selected,%eax
 inc %eax
 mov $3936,%di
 mov $0x70,%bh
 call number
 mov $of,%si
 mov $0x70,%ah
 call puts
countItems:
 movzwl total,%eax
 mov $3954,%di
 mov $0x70,%bh
 call number
 mov $items,%si
 mov $0x70,%ah
 call puts
 mov $0x0301,%dx
 cmpw $0,total
 jne showList
 at 3,3,empty,0x1e
 jmp ready
showList:
 mov $rows,%bp
 mov base,%dx
 mov $480,%di
entry:
 push %di
 mov $0x1f,%bh
 cmp selected,%dx
 jne normal
 mov %bp,current
 mov $0x70,%bh
 mov $0x7020,%ax
 mov $39,%cx
 rep stosw
 sub $78,%di
normal:
 add $6,%di
 lea 9(%bp),%si
 mov %bh,%ah
 call puts
 pop %di
 push %di
 add $37*2,%di
 testb $0x10,(%bp)
 jnz folder
 movl 5(%bp),%eax
 call number
 jmp endEntry
folder:
 sub $16,%di
 mov $folderText,%si
 mov %bh,%ah
 call puts
endEntry:
 pop %di
 add $160,%di
 add $32,%bp
 inc %dx
 cmp total,%dx
 jae cursor
 cmp $(rows+16*32),%bp
 jb entry
cursor:
 mov selected,%dh
 and $15,%dh
 add $3,%dh
 mov $1,%dl
ready:
 call locate
key:
 call readKey
 cmp $27,%al
 je quit
 cmp $8,%al
 je parent
 cmp $'M',%al
 je mkdir
 cmpw $0,total
 je key
 mov current,%si
 add $9,%si
 mov %si,src
 cmp $13,%al
 je open
 cmp $'V',%al
 je view
 cmp $'R',%al
 je rename
 cmp $'D',%al
 je remove
 cmp $'C',%al
 je copy
 mov selected,%bx
 cmp $0x47,%ah
 je top
 cmp $0x4f,%ah
 je last
 cmp $0x48,%ah
 je up
 cmp $0x50,%ah
 je down
 cmp $0x49,%ah
 je previous
 cmp $0x51,%ah
 jne key
 add $15,%bx
down:
 inc %bx
 cmp total,%bx
 jb move
last:
 mov total,%bx
 dec %bx
 jmp move
previous:
 sub $15,%bx
 jc top
up:
 sub $1,%bx
 jc top
move:
 mov %bx,selected
 and $0xfff0,%bx
 cmp base,%bx
 jne scan
 jmp draw

parent:
 cmpb $0,path
 je key
 mov $dots,%dx
 jmp cd
open:
 call source
 jc unsafe
 testb $0x10,-9(%si)
 jz file
 mov %si,%dx
cd:
 mov $0x3b,%ah
 int $0x21
 jc failed
 jmp top
file:
 lodsb
 or %al,%al
 jz view
 cmp $'.',%al
 jne file
 cmpl $0x004d4f43,(%si) # COM
 je run
 cmpl $0x00455845,(%si) # EXE
 je run
 cmpl $0x00544142,(%si) # BAT
 jne view

# Only a checked name can enter the /C tail. Prefix with .\ to prevent
# execution of internal commands or programs from a different directory.
run:
 push %ds
 pop %es
 mov %ds,cmdseg
 mov %ds,fcbseg
 mov %ds,fcbseg2
 mov src,%si
 mov $app,%di
1:
 lodsb
 or %al,%al
 jz 2f
 stosb
 jmp 1b
2:
 movb $13,(%di)
 sub $(cmd+1),%di
 mov %di,%ax
 mov %al,cmd
 mov $3,%ax
 int $0x10
 movb $1,childError
 mov $shell,%dx
 mov $params,%bx
 mov $0x4b00,%ax
 int $0x21
 push %cs
 pop %ds
 push %ds
 pop %es
 jc restore
 mov $0x4d,%ah
 int $0x21
 or %ax,%ax
 jnz restore
 movb $0,childError
restore:
 # A child can change the active drive and directory even when it fails.
 call init
 mov $slash,%dx
 mov $0x3b,%ah
 int $0x21
 jc quit
 cmpb $0,path
 je restored
 mov $path,%dx
 mov $0x3b,%ah
 int $0x21
 jc root
restored:
 cmpb $0,childError
 jne failed
 jmp scan

mkdir:
 mov $newFolder,%si
 call prompt
 mov $0x39,%ah
 int $0x21
 jc failed
 jmp scan

rename:
 call source
 jc unsafe
 mov $newName,%si
 call prompt
 push %ds
 pop %es
 mov %dx,%di
 mov src,%dx
 mov $0x56,%ah
 int $0x21
 jc failed
 jmp scan

remove:
 call source
 jc unsafe
 bar 20,0x4f
 at 20,2,confirm,0x4f
 mov src,%si
 call puts
 call readKey
 cmp $'Y',%al
 jne draw
 mov src,%si
 mov %si,%dx
 mov $0x41,%ah
 testb $0x10,-9(%si)
 jz 1f
 mov $0x3a,%ah
1:
 int $0x21
 jc failed
 jmp scan

# Never truncate an existing file. On a short write, I/O error or close
# failure remove only the incomplete destination we exclusively created.
copy:
 call openRead
 mov %ax,inFile
 mov $copyName,%si
 call getName
 jc closeCancel
 xor %cx,%cx
 mov $0x5b,%ah
 int $0x21
 jc closeFailed
 mov %ax,outFile
copyLoop:
 mov inFile,%bx
 mov $4096,%cx
 mov $buffer,%dx
 mov $0x3f,%ah
 int $0x21
 jc partial
 test %ax,%ax
 jz copied
 mov %ax,%cx
 mov outFile,%bx
 mov $0x40,%ah
 int $0x21
 jc partial
 cmp %cx,%ax
 jne partial
 jmp copyLoop
copied:
 call closeOut
 jc erase
 call closeIn
 jmp scan
partial:
 call closeOut
erase:
 mov $name,%dx
 mov $0x41,%ah
 int $0x21
closeFailed:
 call closeIn
 jmp failed
closeCancel:
 call closeIn
 jmp canceled
closeOut:
 mov outFile,%bx
 jmp close
closeIn:
 mov inFile,%bx
close:
 mov $0x3e,%ah
 int $0x21
 ret
openRead:
 call source
 jc badSource
 testb $0x10,-9(%si)
 jnz readFail
 mov %si,%dx
 mov $0x3d00,%ax
 int $0x21
 jc readFail
 ret
badSource:
 pop %ax
 jmp unsafe
readFail:
 pop %ax
 jmp failed

# Read at most one 4 KiB chunk. Render bytes literally, never as terminal
# controls. Scroll over 72-column wrapped lines inside this bounded preview.
view:
 call openRead
 mov %ax,%bx
 mov $4096,%cx
 mov $buffer,%dx
 mov $0x3f,%ah
 int $0x21
 pushf
 push %ax
 call close
 pop %ax
 popf
 jc failed
 mov %ax,%bp
 call header
 at 0,2,viewer,0x30
 mov src,%si
 call puts
 bar 24,0x30
 at 24,2,viewKeys,0x30
 mov $buffer,%si
viewPage:
 mov $160,%di
 mov $0x1f20,%ax
 mov $1840,%cx
 rep stosw
 mov $322,%di
 mov $21,%dx
viewLine:
 mov $72,%cx
 push %di
viewChar:
 test %bp,%bp
 jz viewEnd
 dec %bp
 lodsb
 cmp $13,%al
 je viewChar
 cmp $10,%al
 je nextLine
 cmp $32,%al
 jae 1f
 mov $' ',%al
1:
 stosw
 loop viewChar
 # A line ending exactly at the wrap column consumes its own newline.
 test %bp,%bp
 jz nextLine
 cmpb $13,(%si)
 jne 1f
 inc %si
 dec %bp
 jz nextLine
1:
 cmpb $10,(%si)
 jne nextLine
 inc %si
 dec %bp
nextLine:
 pop %di
 add $160,%di
 dec %dx
 jnz viewLine
 test %bp,%bp
 jz previewDone
 push %si
 mov $0x1702,%dx
 call locate
 call readKey
 pop %si
 cmp $27,%al
 je draw
 jmp viewPage
viewEnd:
 pop %di
previewDone:
 at 23,2,viewDone,0x1e
 mov $0x1702,%dx
 call locate
 call readKey
 jmp draw

prompt:
 call getName
 jc noName
 ret
noName:
 pop %ax
canceled:
 cmpb $0,name
 je draw
unsafe:
 mov $badName,%si
 jmp alert
failed:
 mov $failure,%si
alert:
 call screen
 bar 20,0x4f
 mov $(20*160+4),%di
 mov $0x4f,%ah
 call puts
 mov $0x1402,%dx
 call locate
 call readKey
 jmp scan

getName:
 push %si
 bar 20,0x30
 mov $(20*160+4),%di
 pop %si
 mov $0x30,%ah
 call puts
 mov $(20*160+36),%di
 xor %bp,%bp
input:
 mov $0x1412,%dx
 mov %bp,%ax
 add %al,%dl
 call locate
 call readKey
 cmp $27,%al
 je cancel
 cmp $13,%al
 je entered
 cmp $8,%al
 je back
 cmp $32,%al
 jb input
 cmp $126,%al
 ja input
 # Retain one extra character so validation rejects overlong input
 # instead of silently renaming or copying to a truncated name.
 cmp $13,%bp
 jae input
 mov %al,name(%bp)
 inc %bp
 mov $0x3f,%ah
 stosw
 jmp input
back:
 test %bp,%bp
 je input
 dec %bp
 sub $2,%di
 movw $0x3020,%es:(%di)
 jmp input
cancel:
 xor %bp,%bp
entered:
 movb $0,name(%bp)
 mov $name,%si
 call validate
 mov $name,%dx
 ret

# Restrict filenames used by DOS to simple ASCII 8.3. No separators,
# wildcards, redirection, shell substitutions or DOS device stems.
source:
 mov src,%si
validate:
 push %si
 xor %cx,%cx
 mov $8,%dl
baseChar:
 lodsb
 cmp $'.',%al
 je extension
 or %al,%al
 jz finish
 cmp $'-',%al
 je letter
 cmp $'_',%al
 je letter
 cmp $'0',%al
 jb invalid
 cmp $'9',%al
 jbe letter
 cmp $'A',%al
 jb invalid
 cmp $'Z',%al
 ja invalid
letter:
 inc %cl
 cmp %dl,%cl
 ja invalid
 jmp baseChar
extension:
 cmp $8,%dl
 jne invalid
 test %cl,%cl
 jz invalid
 mov $3,%dl
 mov %cl,%ch
 xor %cl,%cl
 jmp baseChar
finish:
 test %cl,%cl
 jz invalid
 pop %si
 push %si
 cmp $8,%dl
 jne 1f
 mov %cl,%ch
1:
 cmp $3,%ch
 jb valid
 movl (%si),%eax
 and $0x00ffffff,%eax
 cmp $3,%ch
 jne 2f
 cmpl $0x4e4f43,%eax
 je invalid
 cmpl $0x585541,%eax
 je invalid
 cmpl $0x4e5250,%eax
 je invalid
 cmpl $0x4c554e,%eax
 je invalid
2:
 cmp $4,%ch
 jne valid
 cmpb $'0',3(%si)
 jb valid
 cmpb $'9',3(%si)
 ja valid
 cmpl $0x4d4f43,%eax
 je invalid
 cmpl $0x54504c,%eax
 je invalid
valid:
 pop %si
 clc
 ret
invalid:
 pop %si
 stc
 ret

screen:
 cld
 mov $0xb800,%ax
 mov %ax,%es
 ret
header:
 call screen
 xor %di,%di
 mov $0x1f20,%ax
 mov $2000,%cx
 rep stosw
 bar 0,0x30
 ret
puts:
 lodsb
 or %al,%al
 jz 1f
 stosw
 jmp puts
1:
 ret
# EAX unsigned, BH attribute, DI one character past the last output digit.
number:
 push %dx
 push %di
 mov $10,%ecx
1:
 xor %edx,%edx
 div %ecx
 push %ax
 mov %bh,%ah
 add $'0',%dl
 mov %dl,%al
 sub $2,%di
 mov %ax,%es:(%di)
 pop %ax
 test %eax,%eax
 jnz 1b
 pop %di
 pop %dx
 ret
locate:
 xor %bh,%bh
 mov $2,%ah
 int $0x10
 ret
readKey:
 xor %ah,%ah
 int $0x16
 cmp $'a',%al
 jb 1f
 cmp $'z',%al
 ja 1f
 sub $32,%al
1:
 ret

title: .asciz "TAF-DOS  /  FILES"
sub: .asciz "PERSONAL DRIVE  /  C:"
drive: .asciz "C:\\"
columns: .asciz "NAME                    BYTES"
tools: .asciz "KEYBOARD"
enterHint: .asciz "Enter   Open folder, run or read"
backHint: .asciz "Bksp    Parent folder"
pageHint: .asciz "PgUp    Previous page    PgDn Next"
viewHint: .asciz "V       View first 4 KiB"
dirHint: .asciz "M       Make folder"
copyHint: .asciz "C       Copy file"
renameHint: .asciz "R       Rename item"
deleteHint: .asciz "D       Delete item"
keys: .asciz "Enter Open  Bksp Up  Esc Desktop"
more: .asciz "M Mkdir   R Rename   C Copy   D Delete"
tip: .asciz "V View    Home / End    PgUp / PgDn"
exitHint: .asciz "DOS 8.3    A-Z  0-9  _  -"
of: .asciz " of"
items: .asciz " items"
empty: .asciz "Empty folder"
folderText: .asciz "<FOLDER>"
confirm: .asciz "Delete? [Y/N]  "
newFolder: .asciz "New folder:"
newName: .asciz "Rename to:"
copyName: .asciz "Copy to:"
badName: .asciz "Use a valid 8.3 name  /  Press a key"
failure: .asciz "DOS operation failed  /  Press a key"
viewer: .asciz "Viewer  /  "
viewKeys: .asciz "Esc Files   Any key More   First 4 KiB"
viewDone: .asciz "End of preview  /  Press a key"
slash: .asciz "\\"
wild: .asciz "*.*"
dots: .asciz ".."
shell: .asciz "A:\\COMMAND.COM"
params: .word 0,cmd
cmdseg: .word 0,0x5c
fcbseg: .word 0,0x6c
fcbseg2: .word 0
cmd: .byte 0
 .ascii " /C .\\"
app: .space 13
selected: .word 0
base: .word 0
total: .word 0
current: .word 0
src: .word 0
inFile: .word 0
outFile: .word 0
childError: .byte 0
name: .space 14
path: .space 128
dta: .space 64
rows: .space 512
buffer:
