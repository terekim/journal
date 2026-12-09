# Card illustrations: plan

Decided by Terence on 2026-12-08. Each haiku card has a picture on the back (haiga: a poem paired with a painting).

## Update 2026-12-08: matched museum art rejected

Terence tried the Haiga Cards prototype. The haiku works: it makes you picture its images. Matched museum art does not: "the art is not the haiku", so the card shows two different things merged into one object, which is confusing. Decisions:
- It is either or. A haiku card's picture must show the haiku's own images, which means drawing it (the trained model route), not matching existing art.
- "One painting a day" (recommending real art from a mood or entry) is a separate product idea, parked. Its value exchange is weaker: people share more about themselves in exchange for original work, not for a database pick.
- Ownership ideas for the card: sign it with PenGPT, date it, write notes on it.

The sections below are kept as the record of what was tested.

## Roadmap

1. **Now, MVP and testing:** a curated library of real public domain prints. Test how the cards land. This may be what launches.
2. **Eventual goal:** our own drawing model, trained on a public domain dataset as its foundation, so every drawing is custom. Launch with it once it is good enough.

Open Sorcery's "never AI images" rule does not apply to the journal.

## Rules

- **Blind, like the haiku.** The picture is chosen from the haiku text alone, never from the entry. A picture that shows something the haiku doesn't (for example a dog, when only the entry mentioned the dog) leaks the entry.
- **Public domain only.** Use the museum's own public domain flag. Credit artist, title, date and museum on the card, and keep the object link.
- **One house style.** Every print is converted to a single ink on the card's paper, so prints from different centuries look like one artist's work.
- **Pick from a checked library, not live search.** Live keyword search is noisy on every museum API. Choose a few hundred prints once, by eye, and tag each one by what it shows (rain, window, bowl, snow field) and by anchor (rest, not alone, it turns). The daily card picks from the library.

## Sources (tested 2026-12-08)

- **Art Institute of Chicago:** `https://api.artic.edu/api/v1/artworks/search?q=<words>` with `query[term][is_public_domain]=true`. Adding `query[bool][must][1][match][classification_titles]=woodblock print` gives a coherent Japanese print set. Images: `https://www.artic.edu/iiif/2/<image_id>/full/843,/0/default.jpg`.
- **The Met:** search `https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&q=<words>` (v1 search returns 410 now), then objects at `/public/collection/v1/objects/<id>` (some ids 404, skip them). Keep `isPublicDomain` true. Black and white etchings suit the single ink look.
- Send a plain User-Agent. Wikimedia rate limits.
- Open Sorcery uses the same two museums (repo terekim/opensorcery, design/round5-brief.md).

## Single ink recipe (prototype)

Grayscale, stretch so the 1st percentile is ink and the 90th percentile is paper, gamma 1.15, colorize black to ink `#1e2634` and white to white, then lay it on the card with `mix-blend-mode: multiply`. Known rough edge: tinted paper and plate marks can still show as a grey rectangle. Crop to the plate, or set the paper point per image.

## Prototype

Haiga Cards: 9 cards from the Phase 1 test runs, with a switch between single ink and the original prints. https://claude.ai/artifact/AhEK72goGUsuecoY4do9C9 (private to Terence).

## Later: our own model

Fine tune an existing open image model on a curated public domain set (a LoRA, roughly 30 to 100 images per style, about 30 minutes and a few dollars on a hosted GPU service). Check the base model's license before launch. The library we build for the MVP becomes the training set, with tags that already say what each image shows.

## Update 2026-12-08 (evening): drawings that depict the haiku help, every time

Terence tested Claude drawn SVG ink sketches on the back of real cards in the private Haiku Journal artifact. His verdict: "the drawings are helping with all of them." They work as translation: a word he did not know (shutters, ledge) became clear once drawn. So the drawing is part of the product, not decoration, and its first job is to show literally what the haiku names, especially the last line. The SVG sketches are a stand in; the trained image model is still the goal. Users choose "Drawing" or "Text only" for the card back.
