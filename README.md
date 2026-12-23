<div align="center">

<img src="src/web/public/logo.svg" width="150" alt="Spinevy logo: a red clothbound book with ivy growing across it in the shape of an S" />

# Spinevy

**Scan a book. See what it is worth. Keep track of your shelves.**

A cozy book scanner and home library you host yourself.

![License: MIT](https://img.shields.io/badge/license-MIT-8f2733?style=flat-square)
![Node 24 or newer](https://img.shields.io/badge/node-24%2B-3a8458?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-63402a?style=flat-square)
![Installable as an app](https://img.shields.io/badge/PWA-installable-cf9040?style=flat-square)

<img src="docs/images/home.webp" width="860" alt="The front page: a large heading, a scan button, a cat asleep on a wooden shelf and a row of 3D books" />

</div>

## What it does

- **Scans books** with your phone's camera, a photo or a handheld USB or Bluetooth scanner. You can also type a title, author or ISBN.
- **Shows what a book is worth** in every condition from new to acceptable, and what a dealer would pay for it.
- **Keeps your library**: what you have, want, sold and skipped, where each copy stands and what you paid. Export it all as CSV.
- **Suggests what to read next** from your own shelves, and tells you why it picked each one.
- **Shows the gaps**: open an author and see everything they wrote, with the books you own standing on the shelf.
- **Works for a household.** Everyone you invite gets a private library.

## A book you can pick up

<img src="docs/images/turning.webp" width="480" align="right" alt="A 3D copy of Dune turning around, then opening its cover" />

Every book has a spine, pages and a thickness that follows its page count. On its own page you can drag it around, or tap to open the cover.

It is plain CSS: no 3D library, no canvas. Everything that moves by itself holds still after twenty seconds without input, and the app respects your reduced-motion setting.

<br clear="right" />

## Have a look around

| | |
|:-:|:-:|
| <img src="docs/images/library.webp" alt="The library: books standing on wooden shelves with their prices" /><br />**Your shelves** | <img src="docs/images/book.webp" alt="A book page with prices for each condition" /><br />**What it is worth** |
| <img src="docs/images/discover.webp" alt="Suggestions, each with the reasons it was picked" /><br />**Picked for you** | <img src="docs/images/author.webp" alt="Everything an author wrote as a bookcase of spines, with the owned ones in colour" /><br />**Every book by an author** |

Pull the cord on the lamp to switch between lamplight and daylight.

<div align="center">
<img src="docs/images/light.webp" width="720" alt="The library in its light theme" />
</div>

### On your phone

<div align="center">
<img src="docs/images/phones.webp" width="900" alt="Four phone screens: scanning, the library, and a book page in the dark and light themes" />
</div>

Install it from the account page and it opens full screen like any other app. Without a connection it still shows your front page as you last saw it.

<sub>The screenshots use demo data, and the prices in them are invented. Book covers belong to their publishers.</sub>

## Try it

You need [Node.js](https://nodejs.org) 24 or newer. There is no database to set up.

```sh
git clone https://github.com/Lebbitheplow/spinevy.git
cd spinevy
npm ci
npm run build
npm run demo
```

Open <http://localhost:4180>. The demo comes with a few books and made-up prices, and needs no account or keys.

## Use it for real

```sh
npm start
```

Open the link it prints to create your account. Your library is a single SQLite file in `data/`.

To scan with your phone on the same network, the page has to be served over HTTPS:

```sh
npm run cert   # once
npm run lan
```

### Where the information comes from

Book details and covers come from [Open Library](https://openlibrary.org) and need no key. For prices, copy `config/.env.example` to `config/.env` and add the ones you want:

| Setting | What it adds |
|---|---|
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | Current asking prices in every condition |
| `EBAY_SHIP_TO_ZIP` | Shipping costs to where you are |
| `BOOKSRUN_API_KEY` | What copies sell for on BooksRun, and what it would pay you |
| `GOOGLE_BOOKS_API_KEY` | Books Open Library does not know |

Without price keys you can still note prices you have seen yourself. Answers are saved and refreshed in the background, so Spinevy stays quick and easy on these services.

### Putting it on a server

`config/server/` has systemd units for the app and a nightly backup. They expect the app in `/opt/spinevy/current`, Node in `/opt/node` and settings in `/etc/spinevy.env`.

Behind a reverse proxy, set `PUBLIC_URL` to the address people type and `TRUSTED_PROXY` to the proxy's IP.

If you use Proxmox, `npm run deploy` tests, builds and installs a release in a container that is already set up this way, and goes back to the previous one if the new one does not start. It reads the container number and host from `config/deploy.env`; see the top of `scripts/deploy.sh`.

## Under the hood

| | |
|---|---|
| **Server** | [Hono](https://hono.dev) on Node, which runs the TypeScript directly, with Node's built-in SQLite |
| **Interface** | [React](https://react.dev), [TanStack Query](https://tanstack.com/query), [wouter](https://github.com/molefrog/wouter) and hand-written CSS |
| **Scanning** | [barcode-detector](https://github.com/Sec-ant/barcode-detector), on your device |

```sh
npm run dev    # server and interface, reloading as you edit
npm test
npm run lint
```

```
src/server   accounts, catalog, pricing, inventory, recommendations
src/web      the interface
src/shared   what both sides agree on
tests        run without a network
```

## License

[MIT](LICENSE). The typefaces, Young Serif and Sofia Sans, are installed from npm under the SIL Open Font License.
