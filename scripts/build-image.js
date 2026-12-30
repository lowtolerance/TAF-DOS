// Install the 1.44 MiB geometry into the dedicated FAT12 loader from FDOS/sys.
// No formatter, system disk or original binary distribution is needed.
import { readFileSync, writeFileSync } from 'node:fs';
import { formatFloppy } from '../src/floppy.js';

const [sector, kernel, shell, image] = process.argv.slice(2);
const boot = readFileSync(sector);
if (boot.length !== 512 || boot.readUInt16LE(510) !== 0xaa55 ||
    boot.toString('ascii',54,62) !== 'FAT12   ' ||
    !boot.includes('KERNEL  SYS')) throw Error('Unsupported boot sector');
boot.write('TAFDOS16', 3, 'ascii');
boot.write('000201010002e000400bf0090012000200', 11, 'hex');
boot.fill(0,28,38); // no hidden sectors, BIOS drive 0, small volume
boot[38] = 0x29;
boot.writeUInt32LE(0x54414616,39);
boot.write('TAF-DOS    ',43,'ascii');
const system = readFileSync(kernel);
if (system.length > 128 * 1024) throw Error('Kernel exceeds loader limit');
writeFileSync(image, formatFloppy(boot, system, readFileSync(shell)));
