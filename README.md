# Vohra Firehawks

Website for three cricket nets and a PS lounge, with live booking by overs and an owner page. React, TypeScript, three.js and Vite on the front; a small Node server with an SQLite database behind it.

## Run it

Double-click **Start website.bat**, or:

    npm ci
    npm run build
    npm start        # http://localhost:4173, owner page at /admin

`npm run dev` starts a development server with the same booking API. `npm test` runs the booking tests. Node 24 or newer is needed.

The owner password is `OWNER_PASSWORD` in `.env`. The server makes a random one on first start. Change it there and restart.

## Put in the real details before going live

| What | Where |
| --- | --- |
| Hours, prices, days ahead, cancelling rule, and the nets: overs, price, minutes per over | `shared/venue.ts` |
| Phone, address, map link, Instagram | `src/content/site.ts` (`contact`) |
| PlayStation setup: console, setups, price, hours | `src/content/site.ts` (`lounge`). Empty entries stay off the page |
| Games on the lounge screen | `lounge.games` in the same file: `name`, `line`, and `film` (the picture: `football`, `city` or `quest`) |
| What the turf has (nets, roof and lamps, turf, second lane) | `src/content/site.ts` (`features`) |
| Questions and answers | `GoodToKnow` in `src/components/Sections.tsx` |
| Pictures (now illustrations) | `src/assets` |
| Full address of the share image | `og:image` in `index.html` |

Run `npm run build` and restart after a change.

## The look

- The first screen is one pane of glass (`src/scene/glass.ts`), broken by a ball. `shards.ts` works out the cracks. The headline is normal page text; the scene prints it on the glass and lays the real text over it, so it can still be selected and read aloud.
- The ball is built in code (`props.ts`). Switching to the PS lounge lets it drop and heals the glass, so the view is one clean pane onto the room.
- The lounge pictures (`hero-lounge.webp`, `lounge-*.webp`) are rendered in Blender with furniture and materials from Poly Haven, which are CC0. The room is an illustration, not a photo of the real one.
- The turf tour (`tour.ts`) is a 3D model of the real hall, built from the photo in `src/assets/hall.webp`. Unlike the photo, it shows all three lanes turfed and set for a game, where the third is still bare soil. Scrolling takes a few steps in, and the scene ends there. The photo itself is shown until the model is ready.
- The PS lounge and the nets are still pictures (`src/assets/lounge-*.webp`, `nets-*.webp`). The games on the lounge screen are original, not the real titles.
- Those scenes, and the small games that used to run in them, are not loaded by the page any more: `src/scene/room.ts`, `stage.ts`, `nets.ts` and `games/`, with `src/lib/over.ts` and `sound.ts`.
- 3D views are made in small steps (`lib/breathe.ts`) when they come near, one at a time, run only while they are on screen, and get coarser on a slow machine.
- Without WebGL, or with reduced motion switched on, the page stays readable and still.

## The owner page

`src/owner.tsx` holds the page; its three parts are in `src/owner`: `DayBoard` (slots), `Revenue` and `Records` (bookings). `BookingSheet` is the panel on the side.

- Revenue is the amount of every booking that is not cancelled, counted on the day of play. "Collected" is the part ticked as paid.
- The owner can book for a walk-in or a caller: time that has started, past days, another price, no phone number. All nets can be closed at once, for a day off. The day board has a lane for each net: tap free time to book or close it. Such a booking has `source` "owner" and does not ring.
- Unpaid games are the ones that have started and are not ticked as paid, however long ago.

## How booking works

- Only the nets are for sale, by overs: 10 cost ₹200, 20 cost ₹350, and every further 5 cost ₹75 (`venue.nets`).
- Overs become minutes: 2.5 for each over, and 5 to change over. So 10 overs keep a net for 30 minutes and 20 for 55, and the next player starts right after.
- The website offers start times that leave no gap too short for 10 overs (`startsFor`), unless nothing else fits.
- Time is kept in pieces of five minutes. Each piece of each net can be in the database once (`pieces` has the primary key date + net + minute), so two people cannot get the same time, even when they press Book together.
- Prices are worked out on the server. Payment is at the turf; the owner ticks bookings as paid.
- The server sends no messages. The owner page looks for new bookings every 10 seconds, whatever day they are for, and rings if alerts are on. It has to be open for that.
- Bookings hold names and phone numbers. They are in `data/bookings.db`, or in Turso when that is set: back them up and keep them private.

## GitHub Pages

`.github/workflows/pages.yml` puts the website on GitHub Pages after every push, with the owner page at `/admin`. Pages has no server, so there the browser talks to a free Supabase database. The database checks everything itself: prices, limits, double bookings and the owner password (`supabase/setup.sql`). `test/cloud.test.ts` holds it to the same answers as the server.

To set it up:

1. Make a free project on supabase.com, in Mumbai.
2. SQL Editor: paste `supabase/setup.sql` and press Run.
3. SQL Editor, in a new query: `select turf.set_password('your owner password');` with 10 characters or more. This is also how to change it later.
4. Project Settings > API Keys: put the project URL and the publishable key in `src/content/cloud.ts`, and push.

The first run after the nets got their own times moves the old hours over (`turf.slots` to `turf.pieces`) and stops hourly bookings of the whole turf. Do it right before the new website goes live. Bookings from before stay, on all three nets.

After a change in `shared/venue.ts` (prices, hours, rules), run `node scripts/setup-sql.ts` and then step 2 again. Bookings stay.

Supabase pauses a free project after a week without visitors; `.github/workflows/keep-awake.yml` looks in twice a week to prevent that. Backups are up to you on the free plan.

Without a project in `cloud.ts`, the website says "Online booking opens soon" and `/admin` keeps its bookings in the browser (`src/lib/device.ts`). To build this copy here: `VITE_SHOWCASE=1 npx vite build`.

## Hosting for free: Render and Turso

Render's free plan runs the server but forgets its files, so the bookings go to a free Turso database (SQLite, online).

1. On turso.tech, make a database near Mumbai or Singapore. Copy its URL (`libsql://...`) and make a token that can read and write.
2. On render.com: New > Blueprint, pick this repository, and fill in the URL, the token and an owner password of 12 characters or more.

The server refuses to start there without them. It goes to sleep after 15 quiet minutes, and the next visitor waits about a minute. The owner stays signed in through that. To end the waiting, change the plan of the service on Render to a paid one; the bookings stay where they are.

## Hosting with a disk

Any host that runs Node all the time and keeps files works without Turso. Set `OWNER_PASSWORD`, `DATABASE` (a path on the disk) and `TRUST_PROXY=1`, and serve it over HTTPS.
