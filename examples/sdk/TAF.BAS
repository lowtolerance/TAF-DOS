' Include these routines after the main QuickBASIC 4.5 program.
FUNCTION TafProbe%
    DIM r AS RegTypeX, result AS RegTypeX
    r.ax = &HD600
    r.bx = TafSignature
    CALL InterruptX(&H2F, r, result)
    TafProbe% = (result.ax = &HD6FF AND result.cx = TafVersion)
END FUNCTION

FUNCTION TafCall% (op%, reqseg%, reqoff%, count%, dstseg%, dstoff%, capacity%, received%)
    DIM r AS RegTypeX, result AS RegTypeX
    received% = 0
    TafCall% = TafUnknown
    IF op% < TafPermissions OR op% > TafClipSet THEN EXIT FUNCTION
    TafCall% = TafInvalid
    IF count% < 0 OR count% > TafMaxIn THEN EXIT FUNCTION
    IF capacity% < 0 OR capacity% > TafMaxOut THEN EXIT FUNCTION
    IF count% THEN
        IF reqseg% = 0 AND reqoff% = 0 THEN EXIT FUNCTION
        IF (CLNG(reqoff%) AND &HFFFF&) + count% > 65536& THEN EXIT FUNCTION
        r.ds = reqseg%
        r.si = reqoff%
    END IF
    IF capacity% THEN
        IF dstseg% = 0 AND dstoff% = 0 THEN EXIT FUNCTION
        IF (CLNG(dstoff%) AND &HFFFF&) + capacity% > 65536& THEN EXIT FUNCTION
        r.es = dstseg%
        r.di = dstoff%
    END IF
    TafCall% = TafUnavailable
    IF NOT TafProbe% THEN EXIT FUNCTION
    r.ax = op%
    r.bx = TafSignature
    r.cx = count%
    r.dx = capacity%
    CALL InterruptX(&H2F, r, result)
    TafCall% = result.ax
    IF result.ax <> TafOk THEN EXIT FUNCTION
    IF result.cx < 0 OR result.cx > capacity% THEN
        TafCall% = TafFailed
    ELSE
        received% = result.cx
    END IF
END FUNCTION
