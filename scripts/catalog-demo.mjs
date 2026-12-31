// Local demonstration using three original, self-contained DOS packages.
// Only bytes built here are installed. Nothing from a user folder is scanned.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {packDosPackage} from '../src/package.js';
import {sdkDemo} from '../examples/sdk/demo.js';
import {browseCatalog,harbor,page} from './catalog-ui.mjs';

// A tiny 8086 pager. Each record holds a pointer to an 80x25 VGA screen
// and three record pointers for keys 1, 2, 3. Zero means stay on the page.
// Build the DOS code and its static pages together on either host OS.
function story(title,scenes) {
  const code=[
    0xb8,3,0,0xcd,0x10,                 // mov ax,3 / int 10h  (text mode)
    0xb4,1,0xb9,7,0x26,0xcd,0x10,      // hide cursor
    0xb8,0,0xb8,0x8e,0xc0,0xfc,        // es=b800h / cld
    0xbd,0,0,                           // mov bp, first record (patched below)
  ];
  const first=code.length-2, paint=code.length;
  code.push(0x3e,0x8b,0x76,0,           // mov si,ds:[bp]
    0x31,0xff,0xb9,0xd0,7,0xf3,0xa5);  // xor di,di / mov cx,2000 / rep movsw
  const read=code.length;
  const exits=[];
  code.push(0x31,0xc0,0xcd,0x16);       // read keyboard through BIOS
  for (const key of [27,81,113]) {
    code.push(0x3c,key,0x74,0);         // cmp al,key / je exit
    exits.push(code.length-1);
  }
  code.push(0x2c,49,0x3c,2,0x77,0);     // sub al,'1' / cmp al,2 / ja read
  code[code.length-1]=read-code.length;
  code.push(0x30,0xe4,0xd1,0xe0,0x89,0xc7,   // di=2*ax
    0x3e,0x8b,0x5b,2,0x85,0xdb,0x74,0);     // bx=ds:[bp+di+2] / jz read
  code[code.length-1]=read-code.length;
  code.push(0x89,0xdd,0xeb,0);                // mov bp,bx / jmp paint
  code[code.length-1]=paint-code.length;
  for (const i of exits) code[i]=code.length-i-1;
  code.push(0xb8,3,0,0xcd,0x10,0xb8,0,0x4c,0xcd,0x21); // restore and exit
  const start=256+code.length;
  const bytes=Buffer.from(code);
  bytes.writeUInt16LE(start,first);
  const links=Buffer.alloc(8*scenes.length);
  const vga=[0,4,2,6,1,5,3,7,8,12,10,14,9,13,11,15];
  const pages=scenes.map(([heading,lines,choices],i)=>{
    const screen=page(80,25);
    screen.bar(0,'  '+title,15,4);
    screen.put(61,0,' TAF-DOS  /  VGA   ',0,6);
    harbor(screen,1,9);
    screen.put(3,11,'╔'+'═'.repeat(72)+'╗',6);
    for (let y=12;y<=21;y++) screen.put(3,y,'║'+' '.repeat(72)+'║',6);
    screen.put(3,22,'╚'+'═'.repeat(72)+'╝',6);
    screen.put(6,13,heading,11);
    lines.forEach((s,j)=>screen.put(6,15+j,s,15));
    links.writeUInt16LE(start+links.length+i*4000,8*i);
    choices.forEach(([label,target],j)=>{
      screen.put(6,19+j,'['+(j+1)+']',14);
      screen.put(11,19+j,label,7);
      links.writeUInt16LE(start+target*8,8*i+2+2*j);
    });
    screen.bar(24,(choices.length===1?'  1':'  1-'+choices.length)+'  Choose        Q  Return to catalog',15,4);
    for (let j=1;j<screen.data.length;j+=2) {
      const a=screen.data[j];
      screen.data[j]=vga[a&15]+16*vga[a>>4];
    }
    return screen.data;
  });
  return Buffer.concat([bytes,links,...pages]);
}

// Same interface, different live readings. D20 detects these from VGA text.
export function patrol() {
  const station=(hp,ammo,fuel,next)=>['NIGHT PATROL',[
    'HP: '+hp+'/100   Ammo: '+ammo+'   Fuel: '+fuel+'%',
    'Inventory: Compass, rope, flare',
    'Dialogue: The fog is lifting.'
  ],[['Advance patrol',next]]];
  return story('HARBOR PATROL',[station(85,12,75,1),station(20,9,35,0)]);
}

const run=[
  ['01   /   A light in the fog',[
    'Three flashes beyond the jetty. A skiff has lost its engine.',
    'The chart marks a reef north of the red buoy.',
    'You have one flare and a coil of rope.'],
    [['Take the short route north',1],['Keep south of the red buoy',2]]],
  ['AGROUND   /   Rescue delayed',[
    'The propeller catches on a ledge. The patrol boat tows you home.',
    'At dawn, the reef sticks six feet above the water.'],
    [['Try again',0]]],
  ['02   /   Alongside',[
    'The skiff drifts into your lantern beam. Its painter is frayed.',
    'The crew is safe but the boat is heading for the rocks.'],
    [['Throw your own line and tow slowly',3],['Light the flare and wait',4]]],
  ['SAFE IN PORT   /   Rescue complete',[
    'Your line holds. Behind you the skiff clears the breakers.',
    'Two sailors and their boat make it back before the fog closes in.'],
    [['Play again',0]]],
  ['ADRIFT   /   The fog thickens',[
    'The flare lights up the fog. The skiff slides out of reach.',
    'The patrol boat picks up the crew. Next time, use the rope.'],
    [['Try again',0]]],
];

const ledger=[
  ['THE NIGHT LEDGER   /   Harbor handbook',[
    'The evening ferry runs between Breakwater, Mill and Cove.',
    'Use the timetable to plan a connection before the last sailing.'],
    [['Outbound departures',1],['Return departures',2],['Pier access',3]]],
  ['EASTBOUND   /   Local time',[
    'Breakwater  20:10   21:30   22:45     Pier 1',
    'Mill        20:35   21:55   23:10     Pier 2',
    'Cove        20:55   22:15   23:30     Pier 3'],
    [['Handbook',0],['Return departures',2]]],
  ['WESTBOUND   /   Local time',[
    'Cove        21:05   22:25   23:40     Pier 3',
    'Mill        21:25   22:45   00:00     Pier 2',
    'Breakwater  21:50   23:10   00:25     Pier 1'],
    [['Handbook',0],['Outbound departures',1]]],
  ['PIER ACCESS   /   After sunset',[
    'At Mill, the step-free boarding ramp is on the south side.',
    'At Cove, follow the lanterns from the quay to Pier 3.',
    'At Breakwater, bicycles board last.'],
    [['Handbook',0]]],
];

export function demoPackages() {
  const directory=mkdtempSync(join(tmpdir(),'taf-catalog-build-'));
  function pack(name,title,description,entry,files) {
    const id='harbor.'+name;
    const manifest={schema:1,id,title,description,entry,author:'Harbor Radio',
      version:'1.0.0',display:'vga',storage:'scratch',grants:[]};
    if (name==='run' || name==='ledger') {
      const pages=name==='run'?run:ledger;
      manifest.enhancement={version:1,scenes:pages.map(([heading,lines,choices])=>({
        mode:'text',width:80,height:25,
        anchors:[{x:2,y:0,value:title.toUpperCase()},{x:6,y:13,value:heading}],
        title:heading,description:name==='run'?'Signal Run / Rescue log':'Night Ledger / Harbor guide',
        lines:lines.map((_,i)=>({x:6,y:15+i,length:69})),
        actions:[...choices.map(([label],i)=>({key:String(i+1),label})),{key:'q',label:'Return to catalog'}]
      }))};
    }
    for (const [file,bytes] of Object.entries(files))
      writeFileSync(join(directory,file),bytes,{flag:'wx'});
    return {id,bytes:packDosPackage({directory,manifest,files:Object.keys(files)})};
  }
  try {
    return [
      pack('run','Signal Run','A skiff drifts toward the reef. Pick a route through the fog in this short rescue adventure.',
        'RUN.COM',{'RUN.COM':story('SIGNAL RUN',run)}),
      pack('ledger','Night Ledger','Look up ferry connections and pier access in a pocket harbor handbook.',
        'LEDGER.COM',{'LEDGER.COM':story('NIGHT LEDGER',ledger)}),
      pack('caller','Caller Report','Check the DOS service probe with the D12 status command. The local demo grants no access to caller data.',
        'SHOW.BAT',{'SHOW.BAT':'@echo off\r\nTAF.COM\r\nPAUSE\r\n','TAF.COM':sdkDemo}),
    ];
  } finally {rmSync(directory,{recursive:true,force:true});}
}

export function seedDemo(catalog) {
  return demoPackages().map(({bytes})=>catalog.install(bytes,catalog.plan(bytes).reviewId));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.length!==2) throw Error('Use node scripts/catalog-demo.mjs');
  const root=mkdtempSync(join(tmpdir(),'taf-catalog-demo-'));
  try {
    const {createDosCatalog}=await import('../src/catalog.js');
    const catalog=createDosCatalog({root});
    seedDemo(catalog);
    await browseCatalog(catalog);
  } finally {rmSync(root,{recursive:true,force:true,maxRetries:3});}
}
