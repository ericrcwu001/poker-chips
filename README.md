# Chip Rack

Poker chips for a home game, on everyone's phone. You bring real cards. The app tracks stacks, blinds, bets, side pots, rebuys and who owes who.

- `src/engine.js` holds the poker rules. `src/app.js` is the interface. `docs/` is the built site that GitHub Pages serves.
- `bun install`, then `bun run build` to rebuild `docs/`.
- `bun test src` checks the rules. `bun run test:e2e`, `test:race` and `test:joins` use Chrome and the live database.

PINs stop mix-ups between friends. They are not strong security.
