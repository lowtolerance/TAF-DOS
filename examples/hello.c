/* Borland Turbo C for 16-bit DOS. TCC HELLO.C */
#include <dos.h>
#include <string.h>

static unsigned char reply[128];

int main(void)
{
    union REGS r;
    struct SREGS segments;
    const char *msg = "Identity unavailable";
    unsigned i, length = strlen(msg);
    memset(&r, 0, sizeof r);
    segread(&segments);
    r.x.ax = 0xd600;
    r.x.bx = 0x4154;
    int86x(0x2f, &r, &r, &segments);
    if (r.x.ax == 0xd6ff && r.x.cx == 0x0100) {
        r.x.ax = 0xd602;
        r.x.bx = 0x4154;
        r.x.cx = 0;
        segments.es = FP_SEG((void far *)reply);
        r.x.di = FP_OFF((void far *)reply);
        r.x.dx = sizeof reply;
        int86x(0x2f, &r, &r, &segments);
        if (!r.x.ax && r.x.cx <= sizeof reply) {
            msg = (const char *)reply;
            length = r.x.cx;
        }
    }
    for (i = 0; i < length; ++i) {
        while (!(inportb(0x3fd) & 0x20)) {}
        outportb(0x3f8, (unsigned char)msg[i]);
    }
    return 0;
}
