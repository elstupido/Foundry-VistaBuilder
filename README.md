# Foundry VistaBuilder

Side-view vista scenes for Foundry Virtual Tabletop: a painted picture in layers, each at its own depth, with
tokens that walk into the picture and shrink as they go.

This repository holds two things:

- **The module** (`dist/foundry-vistabuilder`), which draws a vista in Foundry.
- **The toolkit** (`vistabuilder/`, Python), which helps make one: a block-out drawn in feet through a camera,
  the token band worked out from that camera, layers, and fog.

## Install the module

In Foundry: Add-on Modules, Install Module, and paste this manifest address:

```
https://raw.githubusercontent.com/elstupido/Foundry-VistaBuilder/master/dist/foundry-vistabuilder/module.json
```

Made on Foundry 14. It has not been tried on any other version.

## What the module does

A scene becomes a vista when it carries `flags["foundry-vistabuilder"]`. The whole flag layout is written out at
the top of `scripts/vistabuilder.mjs`.

- **Layers at depths.** Each layer has an elevation in feet. Far layers hang back as the view moves and near
  layers run ahead.
- **The token band.** A token's elevation is its distance into the picture. Its row on the screen and its size
  follow from that, so a figure at the back of the walked ground is as small as the picture says it should be.
- **Fog of war by columns.** A vista is seen side on, so it is revealed in columns as tokens walk along it, and
  the fog fades back from the revealed edge. Foundry's own scene settings drive it: Exploration Mode (none,
  individual or shared), the unexplored colour and image, and Reset Fog.
- **Walking, flying and action clips.** A token's walk clip plays while it moves; a token can take to the air; a
  clip can be played once on a token for everyone watching.
- **Effects.** Smoke, sun shafts, a bed of embers, foliage sway, mist, motes, falling water and more, set on a
  polygon or on a layer through `flags["vistabuilder-fx"]`.
- **A minimap, a tilt-shift camera, scene transitions and floors.**

## The toolkit

Python 3 with Pillow and NumPy.

```
python -m unittest discover tests
python examples/well.py
```

The stages live in `vistabuilder/stages/`: `blockout`, `paint`, `layers`, `flags`. The block-out's camera decides
the token band, and the later stages refuse a band that disagrees with its camera. Fog is on unless a vista's
`fog.toml` says `fog = false`.

The toolkit does not yet pack layers into atlas pages or create the scene in Foundry for you.

## State of things

This is an early release from one table's working module. It has been run in one world. Expect rough edges, and
please report them in the issues.

## How it was written

The code in this repository was written with an AI coding assistant (Anthropic's Claude) under the direction of
the author, and tested at the author's table. No art is shipped with the module.

## Licence

GNU General Public License, version 3. See `LICENSE`.
