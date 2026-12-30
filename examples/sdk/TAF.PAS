{ Turbo Pascal 6/7 for DOS. Use @Buffer[1] for a non-empty buffer. }
unit Taf;
interface
uses Dos;

const
  TafSignature     = $4154;
  TafVersion       = $0100;
  TafMaxIn         = 8196;
  TafMaxOut        = 1024;

  TafPermissions   = $d601;
  TafIdentity      = $d602;
  TafTime          = $d603;
  TafOnline        = $d604;
  TafSend          = $d605;
  TafReceive       = $d606;
  TafGet           = $d607;
  TafPut           = $d608;
  TafNotify        = $d609;
  TafScore         = $d60a;
  TafLeader        = $d60b;
  TafAward         = $d60c;
  TafAchievements  = $d60d;
  TafBitmap        = $d60e;
  TafAudio         = $d60f;
  TafLink          = $d610;
  TafNet           = $d611;
  TafSession       = $d612;
  TafClipGet       = $d613;
  TafClipSet       = $d614;

  TafVideo         = TafBitmap;
  TafUser          = TafIdentity;
  TafChat          = TafSend;
  TafFiles         = TafGet;
  TafClipboard     = TafClipGet;

  TafOk            = 0;
  TafUnknown       = 1;
  TafDenied        = 2;
  TafInvalid       = 3;
  TafTooSmall      = 4;
  TafUnavailable   = 5;
  TafLimit         = 6;
  TafFailed        = 7;

function TafProbe: Boolean;
function TafCall(Op: Word; Request: Pointer; Count: Word; Reply: Pointer;
                 Capacity: Word; var Received: Word): Word;

implementation

function TafProbe: Boolean;
var
  R: Registers;
begin
  FillChar(R, SizeOf(R), 0);
  R.AX := $D600;
  R.BX := TafSignature;
  Intr($2F, R);
  TafProbe := (R.AX = $D6FF) and (R.CX = TafVersion)
end;

function TafCall(Op: Word; Request: Pointer; Count: Word; Reply: Pointer;
                 Capacity: Word; var Received: Word): Word;
var
  R: Registers;
begin
  Received := 0;
  TafCall := TafUnknown;
  if (Op < TafPermissions) or (Op > TafClipSet) then Exit;
  TafCall := TafInvalid;
  if (Count > TafMaxIn) or (Capacity > TafMaxOut) then Exit;
  FillChar(R, SizeOf(R), 0);
  if Count <> 0 then begin
    if Request = nil then Exit;
    R.DS := Seg(Request^);
    R.SI := Ofs(Request^);
    if LongInt(R.SI) + Count > 65536 then Exit
  end;
  if Capacity <> 0 then begin
    if Reply = nil then Exit;
    R.ES := Seg(Reply^);
    R.DI := Ofs(Reply^);
    if LongInt(R.DI) + Capacity > 65536 then Exit
  end;
  TafCall := TafUnavailable;
  if not TafProbe then Exit;
  R.AX := Op;
  R.BX := TafSignature;
  R.CX := Count;
  R.DX := Capacity;
  Intr($2F, R);
  TafCall := R.AX;
  if R.AX <> TafOk then Exit;
  if R.CX > Capacity then TafCall := TafFailed
  else Received := R.CX
end;

end.
