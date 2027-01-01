"""Apply to a disposable Relay experimental/rbi-gameplay checkout only."""
from pathlib import Path
import shutil, sys
src=Path(sys.argv[1])/'src'
engine=src/'rbi_engine.hpp'
terminal=src/'terminal.cpp'
e,t=engine.read_bytes(),terminal.read_bytes()
old=b'std::make_unique<Runtime>(code, std::move(sink))'
if e.count(old)!=1 or t.count(b'IDX1 RBI1\\x1b')!=1:
    raise SystemExit('Unexpected Relay revision')
for name in ['surface.hpp','adapter.hpp']:
    shutil.copyfile(Path(__file__).with_name(name),src/name)
e=e.replace(b'#include "rbi.hpp"',b'#include "rbi.hpp"\n#include "surface.hpp"')
e=e.replace(b'inline std::unique_ptr<Decoder> decoder(',b'#include "adapter.hpp"\ninline std::unique_ptr<Decoder> decoder(')
engine.write_bytes(e.replace(old,b'std::make_unique<SurfaceDecoder>(code, std::move(sink))'))
terminal.write_bytes(t.replace(b'IDX1 RBI1\\x1b',b'IDX1 RBI1 SURFACE1\\x1b'))
