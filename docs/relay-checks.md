# D43 · Signal Run over SSH

An isolated VPS ran the original RUN.COM under TAF-DOS FreeDOS. The
Windows Relay test harness used a hidden 768 × 720 window, GDI fallback
and a D3D11 offscreen comparison. Both runs verified the SSH host pin.
The active game surface was 720 × 400. The hidden client was silent.

| Route | Keys | First RBI from client start | Received bytes | Captures |
| --- | --- | ---: | ---: | ---: |
| A | 1, 1, 2, 1 | 1554 ms | 22,584 | 5 |
| B | 2, 2, 1, 2, 1 | 1438 ms | 22,695 | 6 |

The first route deliberately runs aground. The second waits for help
and drifts away. Both retries end in a successful tow. Each row below
compares the frame's state CRC with the client's painted image CRC.
All eleven matched and no capture differed between the two renderers.

| Route | Sequence | Choice | Scene | Matched CRC32 | Key to paint (ms) |
| --- | ---: | --- | --- | ---: | ---: |
| A | 1 | - | 01 / A light in the fog | 2961023427 | — |
| A | 2 | 1 | AGROUND / Rescue delayed | 766989704 | 152.596 |
| A | 3 | 1 | 01 / A light in the fog | 2961023427 | 158.582 |
| A | 4 | 2 | 02 / Alongside | 1433348297 | 199.127 |
| A | 5 | 1 | SAFE IN PORT / Rescue complete | 1283990128 | 125.483 |
| B | 1 | - | 01 / A light in the fog | 2961023427 | — |
| B | 2 | 2 | 02 / Alongside | 1433348297 | 111.106 |
| B | 3 | 2 | ADRIFT / The fog thickens | 3855989648 | 184.73 |
| B | 4 | 1 | 01 / A light in the fog | 2961023427 | 159.497 |
| B | 5 | 2 | 02 / Alongside | 1433348297 | 250.39 |
| B | 6 | 1 | SAFE IN PORT / Rescue complete | 1283990128 | 138.259 |

Timing uses the same client clock from synthetic keydown dispatch to
paint of the next scene. Nine transitions gave a median of 158.582 ms.
This is a turn-based game. There is no continuous frame-rate claim,
physical-display measurement or multi-user load test.
