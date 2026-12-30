' Microsoft QuickBASIC 4.5 for DOS. Start QB /L QB with QB.BI on INCLUDE.
'$INCLUDE: 'QB.BI'
DIM r AS RegTypeX, result AS RegTypeX
DIM reply AS STRING * 128
DIM msg AS STRING
msg = "Identity unavailable"
r.ax = &HD600
r.bx = &H4154
CALL InterruptX(&H2F, r, result)
IF result.ax = &HD6FF AND result.cx = &H100 THEN
  r.ax = &HD602
  r.bx = &H4154
  r.cx = 0
  r.es = VARSEG(reply)
  r.di = VARPTR(reply)
  r.dx = LEN(reply)
  CALL InterruptX(&H2F, r, result)
  IF result.ax = 0 AND result.cx >= 0 AND result.cx <= LEN(reply) THEN
    msg = LEFT$(reply, result.cx)
  END IF
END IF
FOR i% = 1 TO LEN(msg)
  WAIT &H3FD, &H20
  OUT &H3F8, ASC(MID$(msg, i%, 1))
NEXT i%
END
