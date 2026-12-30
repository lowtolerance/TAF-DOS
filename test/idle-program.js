// A tiny 8086 COM for the real FreeDOS guest, generated identically on
// Windows and Linux. Alternate original and enhanced BIOS keyboard calls.
export function idleProgram(keys=3) {
  if (!Number.isInteger(keys) || keys<1 || keys>60) throw RangeError('Expected 1–60 keys');
  const code=[
    0xb8,3,0,0xcd,0x10,                // mode 03h
    0xb8,0,0xb8,0x8e,0xc0,             // ES = B800h
    0x31,0xff,0xfc,                    // DI = 0, CLD
  ];
  function print(text) {
    for (const ch of text) code.push(0xb8,ch.charCodeAt(0),0x0f,0xab); // MOV AX,cell / STOSW
  }
  print('READY ');
  code.push(0xb9,keys,0,0xb2,1);        // CX = count, DL = status function
  const poll=code.length;
  code.push(0x88,0xd4,0xcd,0x16,        // MOV AH,DL / INT 16h
    0x74,0xfa,                         // JZ poll
    0x88,0xd4,0xfe,0xcc,0xcd,0x16,     // read with corresponding AH = 00h or 10h
    0xb4,0x0a,0xab,                    // echo AL as a bright green cell
    0x80,0xf2,0x10,                    // XOR DL,10h
    0xe2,0);                           // LOOP poll
  code[code.length-1]=poll-code.length;
  print(' ACTIVE');
  const paint=code.length;
  code.push(0x26,0xfe,0x06,158,0,      // INC BYTE PTR ES:[158] (last column)
    0xb4,1,0xcd,0x16,                  // check for key
    0x74,0);                           // JZ paint
  code[code.length-1]=paint-code.length;
  code.push(0x31,0xc0,0xcd,0x16,       // read key
    0x3c,13,0x75,0);                   // wait for Enter
  code[code.length-1]=paint-code.length;
  code.push(0xb8,0,0x4c,0xcd,0x21);    // return zero to DOS
  return Buffer.from(code);
}
