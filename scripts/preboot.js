import { preboot } from '../src/machine.js';
const video=process.argv.includes('--video');
for (const xms of [false,true]) console.log('Clean FreeDOS',xms?'XMS':'base',await preboot({xms,video}));
