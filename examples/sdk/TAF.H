/* Turbo C for 16-bit DOS. Provide conventional-memory far pointers.
   Input and output may overlap. Store the byte count separately. */
#ifndef TAF_DOS_H
#define TAF_DOS_H
#include <dos.h>
#include <string.h>

#define TAF_SIGNATURE      0x4154u
#define TAF_VERSION        0x0100u
#define TAF_MAX_IN         8196u
#define TAF_MAX_OUT        1024u

#define TAF_PERMISSIONS    0xd601u
#define TAF_IDENTITY       0xd602u
#define TAF_TIME           0xd603u
#define TAF_ONLINE         0xd604u
#define TAF_SEND           0xd605u
#define TAF_RECEIVE        0xd606u
#define TAF_GET            0xd607u
#define TAF_PUT            0xd608u
#define TAF_NOTIFY         0xd609u
#define TAF_SCORE          0xd60au
#define TAF_LEADER         0xd60bu
#define TAF_AWARD          0xd60cu
#define TAF_ACHIEVEMENTS   0xd60du
#define TAF_BITMAP         0xd60eu
#define TAF_AUDIO          0xd60fu
#define TAF_LINK           0xd610u
#define TAF_NET            0xd611u
#define TAF_SESSION        0xd612u
#define TAF_CLIP_GET       0xd613u
#define TAF_CLIP_SET       0xd614u

#define TAF_VIDEO          TAF_BITMAP
#define TAF_USER           TAF_IDENTITY
#define TAF_CHAT           TAF_SEND
#define TAF_FILES          TAF_GET
#define TAF_CLIPBOARD      TAF_CLIP_GET

#define TAF_OK             0u
#define TAF_UNKNOWN        1u
#define TAF_DENIED         2u
#define TAF_INVALID        3u
#define TAF_TOO_SMALL      4u
#define TAF_UNAVAILABLE    5u
#define TAF_LIMIT          6u
#define TAF_FAILED         7u

static int taf_probe(void)
{
    union REGS r;
    memset(&r, 0, sizeof r);
    r.x.ax = 0xd600;
    r.x.bx = TAF_SIGNATURE;
    int86(0x2f, &r, &r);
    return r.x.ax == 0xd6ff && r.x.cx == TAF_VERSION;
}

/* Binary operation. Pass NULL for either unused buffer. Never retry a
   failed write implicitly. A disabled or missing service returns no bytes. */
static unsigned taf_call(unsigned op, const void far *request, unsigned size,
                         void far *reply, unsigned capacity, unsigned *used)
{
    union REGS r;
    struct SREGS s;
    if (used) *used = 0;
    if (op < TAF_PERMISSIONS || op > TAF_CLIP_SET) return TAF_UNKNOWN;
    if (size > TAF_MAX_IN || capacity > TAF_MAX_OUT ||
        (size && (!request || (unsigned long)FP_OFF(request) + size > 65536UL)) ||
        (capacity && (!reply || (unsigned long)FP_OFF(reply) + capacity > 65536UL)))
        return TAF_INVALID;
    if (!taf_probe()) return TAF_UNAVAILABLE;
    memset(&r, 0, sizeof r);
    segread(&s);
    r.x.ax = op;
    r.x.bx = TAF_SIGNATURE;
    if (size) {
        s.ds = FP_SEG(request);
        r.x.si = FP_OFF(request);
    }
    r.x.cx = size;
    if (capacity) {
        s.es = FP_SEG(reply);
        r.x.di = FP_OFF(reply);
    }
    r.x.dx = capacity;
    int86x(0x2f, &r, &r, &s);
    if (r.x.ax != TAF_OK) return r.x.ax;
    if (r.x.cx > capacity) return TAF_FAILED;
    if (used) *used = r.x.cx;
    return TAF_OK;
}
#endif
