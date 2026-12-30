' QuickBASIC 4.5. Start QB /L QB with QB.BI on INCLUDE.
'$INCLUDE: 'QB.BI'
'$INCLUDE: 'TAF.BI'
DIM reply AS STRING * 1024
DIM used%, status%, i%, c%, budget&
status% = TafCall%(TafUser, 0, 0, 0, VARSEG(reply), VARPTR(reply), LEN(reply), used%)
IF status% <> TafOk OR used% = 0 THEN
    IF status% = TafDenied THEN
        reply = "Denied"
    ELSE
        reply = "Unavailable"
    END IF
    used% = LEN(RTRIM$(reply))
END IF
FOR i% = 1 TO used%
    c% = ASC(MID$(reply, i%, 1))
    IF c% < 32 OR c% = 127 THEN c% = 63
    PRINT CHR$(c%);
    IF UCASE$(LTRIM$(RTRIM$(COMMAND$))) = "/S" THEN
        budget& = 65535&
        DO WHILE (INP(&H3FD) AND &H20) = 0
            budget& = budget& - 1
            IF budget& = 0 THEN END
        LOOP
        OUT &H3F8, c%
    END IF
NEXT i%
PRINT
END
'$INCLUDE: 'TAF.BAS'
