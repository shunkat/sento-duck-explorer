# Required exploration route verification — 2026-12-01

The user requested a route audit and changes, then authorized this Codex session
to perform the final normal-input play and publish if it succeeded. The checked
game revision is `ea65752d259ab5ada7d601aea1d2699c7425f66b`. This is Codex
implementation and verification, not new Kiro execution or the user's own play.

## Automated checks and independent review

The complete Vitest suite passed: 457 tests in 49 files. The production build
with the repository URL base, 21 Python checks, source/distribution publication
scans and diff checks passed. The independent reviewer reported no remaining
required findings. These checks include premature bottle/key/exit attempts,
required-area coverage, all eight checkpoint continuations and rescue input
isolation. Input-driven simulation is separate from the browser play below.

## Fixed-version normal-input play

Codex completed one route on 2026-12-01 (Japan time), using Google Chrome for
Testing and the production preview. The game source, models, dependencies,
build and server stayed fixed during play. Only normal WASD/E/C/Escape input
and the settings recovery button were used; no game state or runtime functions
were injected. The preview's repository base was corrected before play began.

The observed route reached the clear screen:

- Duck crossed the narrow water hole, collected the first bottle, returned to
  the shallow kids pool and grew into Child with the second bottle.
- Child passed the narrow passage, requested the guardian's escort, dried at
  the sauna entrance and passed all three crowd gaps to the third bottle.
- After moving away, the settings button restored the named third-bottle
  checkpoint. The HUD retained Child and three bottles. Child then traversed
  the gaps in reverse and returned to the bath hall.
- The fourth bottle in the open-air area grew Child into Adult. Adult reached
  the garden bank, collected its shoe-locker key and returned through the bath
  hall and changing room.
- Adult dressed at the locker, used the key to put on shoes in the genkan,
  opened the front door and reached the street. The HUD showed four bottles
  and shoes worn; the clear screen described the sauna, open-air and garden route.

No progression failure occurred in that play. The map, bottle counters, key and
shoe feedback and recovery destination were visible. The final documentation
commit changes no source, model, dependency or build setting, so it retains
this fixed game version's evidence without another full playthrough.

## Scope and limits

This checks the desktop keyboard route and one live recovery. Premature-action
refusals, all checkpoint variants and failure rules are covered by automated
tests; they were not all repeated manually. Mobile/touch play, every possible
detour and a complete visual or camera review were not performed in this run.
The contest and submission limitations in [kiroween-review.md](kiroween-review.md)
remain separate. Publication success is established by the Pages workflow and
the live `version.json`, rather than by the local play alone.
