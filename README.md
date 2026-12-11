# Rules Library

Offline-first PWA for looking up wargame special rules. Every game is data.

    npm install
    npm run dev            # local dev server
    npm test               # data model, import, search, rule card tests
    npm run build          # installable offline PWA → dist/
    npm run preview:single # one-file preview → dist-single/index.html

## Import format (rules-library/v1)
One file per source (book, PDF download, FAQ). See src/fixtures.ts (test data only) for a full example.

    { "format": "rules-library/v1",
      "system": { "name": "Horus Heresy" },
      "edition": { "name": "3.0" },
      "source": { "title": "Age of Darkness Rulebook", "kind": "rulebook", "isCore": true, "published": "2025-06-21" },
      "rules": [{ "name": "Rending (X)", "category": "Special Rule", "parameters": [{ "name": "X", "kind": "roll" }],
                  "phase": "Shooting / Assault", "summary": "...", "fullText": "...", "page": 300,
                  "aliases": [], "related": ["..."] }],
      "amendments": [{ "rule": "Rending", "type": "replace", "find": "...", "text": "...", "page": 2 }],
      "entities": [{ "name": "...", "type": "unit", "faction": "...", "unitType": "Infantry", "subTypes": ["Line"],
                     "role": "...", "stats": { "M": 7, "WS": 4, "Sv": "3+" }, "rules": ["Rending (4+)"],
                     "wargear": ["Bolter", "Frag Grenades"] }] }

Core rules: category "Core Rule" plus "section" (e.g. "Assault Phase") to read them in book order.
Unit types/sub-types: add them as rules (category "Unit Type") and units link to them by name.
Q&As covering several rules: amendments[].alsoRules = ["Deep Strike", "Charging"].

CSV: one rule per row (name,category,aliases,parameters,phase,summary,fullText,page,tags,related,faction,overrides),
lists separated by "|", optional first line `#source,title,kind,published,version,isCore,system,edition`.

A library file holds many books in one: `{ "format": "rules-library/bundle-v1", "books": [ … ] }`, each book a
full rules-library/v1 object. Books import core first, then oldest to newest. `source.replaces` (a list of older
versions or titles) removes those copies. After picking several books, the app can save them as one library file.

## Supabase
Sign-in is invite only, with an emailed code. The invite list is in the project's `codecii_access` table; the owner manages
it in the app under About. The app asks `codecii_my_role()` whether an account is on the list.

supabase/migrations/0001_library.sql: private per-user tables with row-level security and a private page-images bucket.
Rules text is your own transcription of books you own: never make these tables public.

## Add a book (owner only)
About > Add a book. Set the limits (largest file size, lowest readable DPI, black and white); the resolution is worked out
from them. The PDF is compressed on the device (pdf.js + pdf-lib + Tesseract, see src/pdfCompressor.ts) and keeps a
searchable text layer, then goes to the private `codecii-sources` bucket with a row in `cdc_source_files`
(supabase/migrations/0005_source_files.sql). Parse sends chosen pages to Claude through the `codecii-parse` edge function
(supabase/functions/codecii-parse, needs the `ANTHROPIC_API_KEY` secret) and saves the merged rules-library/v1 file beside
the PDF, checked with the importer. A fourth version number (0.9.7.5, 0.9.7.6…) marks an owner-only build with no release notice.

Reading runs in six steps (src/parse2, the same code as the Add a book test model): book sheet, pages, rework, book check,
checks in code, pictures. Rework is automatic: failed pages are read again, anything the sheet names that no page produced is
looked for on its page, weapons read as one entry per mode are joined, and what units carry is linked to its entries (counts,
mounts, plurals and "(X only)" handled), with one Claude look-up for whatever is still missing. Slot charts, maps and a book's
own role badges are drawn in house style. The base army is a Quartermaster list (public/addbook/qm, used to match names) or
none; only the Anathema Psykana template (Chris Curtis, used with permission) can be exported as a changed .qmtemplate.

## Withdrawing a book

A library file can list books taken out of it: `"withdrawn": [{ "title": "Additional Rules: Warsmith Dominus" }]`
(an `edition` narrows it). Get latest library removes a withdrawn book from the device and says so.

## Add-ons

Optional books, such as fan-made armies (the Orks army list, Legacies of the Silent Sisterhood), ride in the one
library file with `"addon": { "type": "fan" | "official", "name": author }` in their `source`. Get latest library brings
in the core books and only the add-ons a device has chosen. Library → Add-ons lists what the library offers, with Add
(stages just that book) and Remove. The choice is kept on each device.

## Quartermaster lists
Army reads `.qmlist` files exactly (src/quartermaster.ts): units, model counts, wargear and points come from the file, with
names written the way list apps print them. The owner gets a check on the army page: units matched, wargear matched only by
a close name, and wargear not in the library. Quartermaster's Horus Heresy 3.0 templates have their own authors; the Anathema Psykana template used for exports is by Chris Curtis, used with permission.

