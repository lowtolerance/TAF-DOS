// Rebuild with scripts/build-freedos.sh. Pin the final floppy and XMS driver
// independently so changing one can never disable integrity checks on the other.
export const sourceHashes = {
  'boot.img': '8190d739ff11a4a0b9dcae200908b7aa66a0da229c247467531b97f4280e2269',
  'HIMEMX.EXE': '5d794b21f2a2a732cf7bdbf00bed20ff8137d94d1c7e5989189e8f6fba87e3f9',
};
