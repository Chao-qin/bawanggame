# Flash Games

## Gold Miner (黄金矿工)

`gold-miner.swf` is the classic Gold Miner game, downloaded from this project's
Flash store mirror (`https://flash.homes/flash/1GYM-20M5-TTD3`, code
`1GYM-20M5-TTD3`). Size 298,548 bytes, SHA-256
`0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb`, Flash 5.
The store notice is in `gold-miner/NOTICE.md` and is copied next to the staged
file as `gold-miner-NOTICE.md`; replace it if a specific redistribution license
is required.

## Fruit Madness

`fruit-madness/FruitMadness.swf` is Vladimir Belyaev's complete ActionScript 3
arcade game. The upstream project says it runs in Ruffle. It is distributed
under the upstream MIT license in `fruit-madness/LICENSE`.

- Source: https://github.com/leinstay/fruitmadness
- Pinned commit: `6efc34bf77af8d461eab3262d01a468f0be7f5cb`
- Controls: start from the title screen with click/touch; move with arrow keys
  or WASD.

## Star Catcher smoke fixture

`sample-game.swf` is an original ActionScript 3 game used to verify Ruffle's
AVM2 startup, vector drawing, text, and touch/mouse input. Tap the star to
increase the score.

The fixture source and compiled SWF are licensed under MIT; see `LICENSE`.

## Rebuild

Use Apache Flex SDK 4.16.1. Set `FLEX_HOME` to the extracted SDK directory. Flex needs the ActionScript API definitions from `playerglobal.swc`; install the 27.0 file under the SDK's player libraries. The upstream `nexussays/playerglobal` repository identifies these files as MPL-1.1. This compiler input is not included in the project or app bundle.

```sh
PLAYERGLOBAL_HOME="$FLEX_HOME/frameworks/libs/player"
mkdir -p "$PLAYERGLOBAL_HOME/27.0"
curl -fL https://raw.githubusercontent.com/nexussays/playerglobal/fef560243029214656d83fc673be0267a1ea0816/27.0/playerglobal.swc -o "$PLAYERGLOBAL_HOME/27.0/playerglobal.swc"
PLAYERGLOBAL_HOME="$PLAYERGLOBAL_HOME" "$FLEX_HOME/bin/mxmlc" -version
PLAYERGLOBAL_HOME="$PLAYERGLOBAL_HOME" "$FLEX_HOME/bin/mxmlc" -target-player=27.0 -output=games/flash/sample-game.swf -static-link-runtime-shared-libraries=true -use-network=false games/flash/src/Main.as
```

Source and license for the compiler API file: <https://github.com/nexussays/playerglobal/tree/fef560243029214656d83fc673be0267a1ea0816/27.0>.

Ruffle is separately licensed under MIT or Apache-2.0. Its license files are
copied into the packaged site with its runtime distribution.

## Determinism

Ruffle 0.8.0 exposes no frame stepping, fixed clock/random seed, or state
snapshot API; two fresh loads of `sample-game.swf` already differ because the
game calls `Math.random()`. Flash netplay therefore stays on host-streamed
shared control rather than deterministic frame sync; see
`docs/superpowers/specs/2026-12-24-classic-console-frame-sync.md` for the
probe evidence and conditions needed to revisit this.
