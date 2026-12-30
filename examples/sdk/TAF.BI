' QuickBASIC 4.5. Include QB.BI and TAF.BI before your program and
' TAF.BAS after it. Use VARSEG and VARPTR on fixed-size buffers.
CONST TafSignature     = &H4154
CONST TafVersion       = &H0100
CONST TafMaxIn         = 8196
CONST TafMaxOut        = 1024

CONST TafPermissions   = &HD601
CONST TafIdentity      = &HD602
CONST TafTime          = &HD603
CONST TafOnline        = &HD604
CONST TafSend          = &HD605
CONST TafReceive       = &HD606
CONST TafGet           = &HD607
CONST TafPut           = &HD608
CONST TafNotify        = &HD609
CONST TafScore         = &HD60A
CONST TafLeader        = &HD60B
CONST TafAward         = &HD60C
CONST TafAchievements  = &HD60D
CONST TafBitmap        = &HD60E
CONST TafAudio         = &HD60F
CONST TafLink          = &HD610
CONST TafNet           = &HD611
CONST TafSession       = &HD612
CONST TafClipGet       = &HD613
CONST TafClipSet       = &HD614

CONST TafVideo         = TafBitmap
CONST TafUser          = TafIdentity
CONST TafChat          = TafSend
CONST TafFiles         = TafGet
CONST TafClipboard     = TafClipGet

CONST TafOk            = 0
CONST TafUnknown       = 1
CONST TafDenied        = 2
CONST TafInvalid       = 3
CONST TafTooSmall      = 4
CONST TafUnavailable   = 5
CONST TafLimit         = 6
CONST TafFailed        = 7

DECLARE FUNCTION TafProbe% ()
DECLARE FUNCTION TafCall% (op%, reqseg%, reqoff%, count%, dstseg%, dstoff%, capacity%, received%)
