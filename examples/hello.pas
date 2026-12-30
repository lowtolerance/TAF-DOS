{ Turbo Pascal 6/7 for DOS. TPC HELLO.PAS }
program Hello;
uses Dos;
var
  r: Registers;
  reply: array[1..128] of Byte;
  i: Word;
  fallback: string;
procedure WriteByte(b: Byte);
begin
  while (Port[$3FD] and $20) = 0 do ;
  Port[$3F8] := b
end;
begin
  fallback := 'Identity unavailable';
  FillChar(r, SizeOf(r), 0);
  r.AX := $D600;
  r.BX := $4154;
  Intr($2F, r);
  if (r.AX = $D6FF) and (r.CX = $0100) then begin
    r.AX := $D602;
    r.BX := $4154;
    r.CX := 0;
    r.ES := Seg(reply);
    r.DI := Ofs(reply);
    r.DX := SizeOf(reply);
    Intr($2F, r);
    if (r.AX = 0) and (r.CX <= SizeOf(reply)) then begin
      for i := 1 to r.CX do WriteByte(reply[i]);
      Halt(0)
    end
  end;
  for i := 1 to Length(fallback) do WriteByte(Ord(fallback[i]))
end.
