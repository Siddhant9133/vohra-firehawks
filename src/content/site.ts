import { cloud } from './cloud'
import type { Net } from '../../shared/venue'

const pages = import.meta.env.VITE_SHOWCASE === '1'
/** On GitHub Pages with a database: booking works, straight from the browser to Supabase. */
export const online = pages && cloud.url !== ''
/** On GitHub Pages without one: it must not take bookings, because nobody would get them. */
export const showcase = pages && !online

/**
 * Words and contact details. Hours, prices, the nets' names and booking rules are in shared/venue.ts.
 * An empty contact detail shows as "coming soon", and its button stays away.
 */
export const contact = {
  /** Ten digits, for calls and WhatsApp. Example: '9876543210' */
  phone: '',
  /** Example: ['Street and landmark', 'Area, City 000000'] */
  address: [] as string[],
  /** The share link of the turf from Google Maps */
  mapsUrl: '',
  /** Without the @ */
  instagram: '',
}

/** The PlayStation setup. Whatever is empty stays off the page. */
export const lounge = {
  /** Example: 'PlayStation 5' */
  console: '',
  /** How many people can play on their own screen at once. Example: 2 */
  stations: 0,
  /** Example: '₹150 an hour for each player' */
  price: '',
  /** Example: 'Every day, 11 AM to midnight' */
  hours: '',
  /** What is on the big screen. `film` picks the picture: football, city, or quest, which stands for the rest of the shelf. */
  games: [
    { name: 'FIFA', film: 'football', line: 'Settle who is really the best in the team. Loser buys the next round.' },
    { name: 'GTA', film: 'city', line: 'Pass the controller round and see how long the car lasts.' },
    { name: 'And many more', film: 'quest', line: 'There is more on the shelf. Ask the team what you can play today.' },
  ] as { name: string; film: 'football' | 'city' | 'quest'; line: string }[],
}

export const features = [
  { title: 'Netted on every side', text: 'Hit it as hard as you like. The ball stays in, and so does the game.' },
  { title: 'A roof, and lamps under it', text: 'You play covered. When the sun goes down, the lights run the whole length of the lane.' },
  { title: 'Turf from end to end', text: 'Stumps stand on spring bases, so they come straight back up after a clean bowled.' },
  { title: 'Another lane next door', text: 'Someone else can bat on the other side of the net while you bowl.' },
]

/** What each net is. `short` stands on its button in the booking. */
export const netWords: Record<Net, { short: string; text: string }> = {
  arm: { short: 'A machine throws the ball', text: 'A machine throws the ball to you, so you can work on one shot again and again.' },
  machine: { short: 'A machine bowls the ball', text: 'The professional machine, the kind serious players train with.' },
  bowl: { short: 'Bowled by hand', text: 'No machine. The ball is bowled by hand, like in a match.' },
}
