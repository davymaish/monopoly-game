# Monopoly

A local pass-and-play Monopoly game for 2–4 players sharing one device.
[Play in your browser](https://davymaish.github.io/monopoly-game/).

## Run locally

Use Node.js 26.13.1. Install dependencies with the pinned pnpm version:

```sh
npm exec --yes --package=pnpm@12.21.0 -- pnpm install --frozen-lockfile
```

Start the game:

```sh
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

## Start a game

Choose 2–4 players, enter their names, select distinct token colors, and choose **Start game**. Players share the device and take turns using the on-screen controls. Follow each prompt to resolve movement, cards, purchases, payments, trades, and other actions; choose **New game** after the results screen to return to setup. Games autosave in the browser and resume after a reload.

## Rules included

The game uses the classic 40-space U.S. board. It includes dice movement, doubles, GO salary, property purchases and auctions, rent, taxes, Chance and Community Chest cards, Jail choices, even building with limited house and hotel supplies, building sales, mortgages, and player trades. When a player cannot pay, legal asset sales and mortgages can be used before bankruptcy; bankruptcy transfers assets according to the creditor, and play ends when one solvent player remains.

## Not included

Games and saved progress stay on this device; there are no accounts or online multiplayer. Free Parking does not award a jackpot, and optional house-rule settings are not available.
