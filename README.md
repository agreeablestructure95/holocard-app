# HoloCard

Business cards you can turn over in your hand on a screen, hand out as a QR code, and watch stand up in AR when someone points a phone at them. It runs in the browser and as an Android app, with no account. Live cards keep themselves up to date: change yours and everyone who has it sees the new version, printed codes included.

**[Open the web app](https://agreeablestructure95.github.io/holocard-app/)** | **[Download the Android app](https://github.com/agreeablestructure95/holocard-app/releases/latest/download/HoloCard.apk)** (Android 8 or later)

![Making a card](docs/make.jpg)
![A received card, the AR view and the card case](docs/phone.jpg)

*The middle picture is the AR view running on a synthetic camera feed, the one used for testing.*

## What it does

- **Make** a card in one of five stocks: engraved, letterpress, deco foil, index card or prism. The card is a lit 3D object; its gilt and foil react as you turn it.
- **Tap what is printed.** The phone number, email and profiles on the back of the card are links.
- **Change it later.** A live card has one link and one code for good. Edit it and tap Update everyone's card; open copies refresh within seconds and kept ones say what is new.
- **Hand it out** as a link, a QR code, or front and back print files (88 × 55 mm, 508 dpi).
- **Scan** a card's code and the card lifts off the paper, with buttons to call, email or open a profile.
- **Keep** cards in a case on your own device, and save any of them to your contacts.

## How it works

**Live cards the server can't read.** The QR code holds only a 16-byte secret. From it HKDF derives the card's id and an AES-256-GCM key, so the [server](server) (a Cloudflare Worker with D1) stores a blob it has no key for.

```
owner key, 32 bytes, never leaves the owner
 ├─ link secret, in the QR code  →  card id + encryption key   (read)
 └─ write token, stored as a hash on the server                (change)
```

The arrows are one-way, so holding a card never lets you change it. Saves name the version they replace, which stops two of the owner's devices from silently overwriting each other. A code this small also has larger squares, so it tracks from further away.

**Fixed cards need no server at all.** The fields are packed, deflated against a fixed dictionary and written into the part of the URL after `#`, which browsers never send to a server. QR codes store the same bytes as decimal digits, because a QR code packs digits more tightly than mixed text. A photo is too big for a QR code, so it travels only in shared links.

**AR without an AR framework.** WebXR is missing on iPhones, so the scanner does the work itself:

1. A worker finds the QR code in the video with jsQR, then searches only around its last position.
2. The four corners give a homography, and Gauss-Newton refines that into a position and rotation.
3. A one-euro filter removes jitter, and Three.js draws the card over the video with a matching camera.

**Foil is a shader.** Holographic foil is treated as a diffraction grating, so its hue depends on the angle between eye, light and grating. Gilt uses the same path with one colour and a travelling sheen.

**Smoothness.** Interface motion uses only transforms and opacity. The card runs on springs with a fixed time step, so it moves the same at 60 or 120 Hz, and repainting is split across frames. If a device falls behind, resolution drops before frame rate does. The Android app asks for the fastest mode the screen offers. iPhone browsers may still cap web pages at 60.

**Cards come from strangers.** Every link on a card is rebuilt from its parts and can only be `https`, `http`, `tel` or `mailto`. Damaged or oversized links are rejected.

## Tested

| What | Result |
|---|---|
| AR on synthetic 1280 × 720 video, 7 poses, both orientations | live card: 7 of 7 tracked, median worst-corner error 0.9 to 1.3 px; fixed card: 6 of 7, up to 1.5 px |
| The pose a fixed card misses | Code 10 times its own width away |
| Unit tests | Card round trips, junk links, unsafe links, contact files, pose recovery; live cards against the real server code on SQLite: ownership, conflicts, take-down, and that no detail or key reaches the server |
| Live cards in the browser | Owner, second owner device and receiver, run against the deployed server |
| Android | Each build is installed on an emulator, opened from a fixed and a live card link, and checked for crashes |

Not measured: AR accuracy and frame rate on real phones. The camera's field of view is assumed to be 65°, so depth is approximate on lenses that differ much from that.

## Trade-offs

- Live cards need the server the first time they are opened. Kept copies still open offline.
- The owner's key is the only proof of ownership. Lose the device and the private link, and the card can no longer be changed.
- Fixed cards cannot be edited after they are handed out.
- Anyone with the link or code can read the card, including later versions, until its owner takes it down.
- Kept cards live in one browser or app and are not synced.

## Run it

```sh
npm install
npm run dev        # the web app
npm test
npm run build && npx cap sync android && cd android && ./gradlew assembleDebug
```

The first version, a Node and PostgreSQL backend, is on the [`archive`](https://github.com/agreeablestructure95/holocard-app/tree/archive) branch.

MIT licence. Built by [Siddharth T. Selvan](https://agreeablestructure95.github.io/), with Claude as a coding assistant.
