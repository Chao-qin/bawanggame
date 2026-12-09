# Unified keyboard controls

## Task contract

| Item | Decision |
|---|---|
| Goal behavior | Treat a control scheme as the single place to configure physical inputs, the on-screen keyboard, and the keys shown on it. |
| Scope | Lobby operation page, scheme details, in-game settings and the floating keyboard menu. |
| Preserve | Existing scheme and keypad preference storage, input capture, per-game touch layouts, display settings, gamepad connection and rumble controls. |
| Acceptance | Remove the separate on-screen keyboard page and in-game tab; expose screen keyboard settings inside scheme details; route both floating keyboard settings actions to the unified operations page. |

## Design

The lobby's operation page lists schemes. Opening a scheme exposes its visibility, layout, placement, size, opacity, split orientation and key mapping. The built-in scheme serves as the runtime family's fallback configuration; a custom scheme can pin its own visibility and layout while inheriting family-wide placement and appearance values. Physical gamepad connection and rumble remain under a separate hardware page.

In a running game, the `操作方案` tab contains the scheme list and details. The active scheme detail includes screen keyboard controls, the existing per-game touch layout editor, screen key mapping and physical input mapping. The separate display and emulator tabs remain available. The floating keyboard menu has one entry into `操作方案`.

No storage migration is required. Existing `keypad.visible` and `keypad.style` scheme overrides continue to resolve before the family preference, and family preferences continue using their current storage keys.

## Verification

- Web unit tests and production build.
- Browser smoke checks for the unified settings tab and floating keyboard menu.
- Report real device validation separately; the repository does not guarantee an Android device is attached.
