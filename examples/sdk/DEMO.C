/* Turbo C for DOS. TCC DEMO.C
   Print the current caller on the console, or add /S for COM1 too. */
#include <stdio.h>
#include "TAF.H"

static unsigned char reply[TAF_MAX_OUT];

int main(int argc, char **argv)
{
    unsigned i, n, status, budget;
    status = taf_call(TAF_USER, NULL, 0, reply, sizeof reply, &n);
    if (status != TAF_OK || !n) {
        const char *fallback = status == TAF_DENIED ? "Denied" : "Unavailable";
        n = strlen(fallback);
        memcpy(reply, fallback, n);
    }
    for (i = 0; i < n; ++i) {
        unsigned char c = reply[i];
        if (c < 32 || c == 127) c = '?';
        putchar(c);
        if (argc != 2 || strcmp(argv[1], "/S") != 0) continue;
        budget = 65535u;
        while (!(inportb(0x3fd) & 0x20))
            if (!--budget) return 1;
        outportb(0x3f8, c);
    }
    putchar('\n');
    return 0;
}
