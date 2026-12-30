{ Turbo Pascal 6/7. TPC /M DEMO.PAS }
program Demo;
uses Taf;
var
  Reply: array[1..TafMaxOut] of Byte;
  I, N, Status, Budget: Word;
  C: Byte;
  Fallback: string;
begin
  Status := TafCall(TafUser, nil, 0, @Reply[1], SizeOf(Reply), N);
  if (Status <> TafOk) or (N = 0) then begin
    if Status = TafDenied then Fallback := 'Denied'
    else Fallback := 'Unavailable';
    N := Length(Fallback);
    Move(Fallback[1], Reply[1], N)
  end;
  for I := 1 to N do begin
    C := Reply[I];
    if (C < 32) or (C = 127) then C := Ord('?');
    Write(Chr(C));
    if ParamStr(1) = '/S' then begin
      Budget := 65535;
      while (Port[$3FD] and $20) = 0 do begin
        Dec(Budget);
        if Budget = 0 then Halt(1)
      end;
      Port[$3F8] := C
    end
  end;
  Writeln
end.
