import { cloud } from './cloud'
import type { Format } from '../../shared/venue'

const pages = import.meta.env.VITE_SHOWCASE === '1'
/** On GitHub Pages with a database: booking works, straight from the browser to Supabase. */
export const online = pages && cloud.url !== ''
/** On GitHub Pages without one: it must not take bookings, because nobody would get them. */
export const showcase = pages && !online

/**
 * Words and contact details. Hours, prices and booking rules are in shared/venue.ts.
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
  /** What is on the big screen. `film` is football or city, which can be played on the page, or quest, a film that stands for the rest of the shelf. */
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

type Dot = [x: number, y: number, kind: 'field' | 'bat' | 'bowl' | 'wait']
/** Where people stand, on a plan of 340 by 200. Every list has the same length so that the dots can walk. */
export const plays: { format: Format; label: string; players: string; hours: number; text: string; dots: Dot[] }[] = [
  {
    format: 'Friendly match', label: 'Friendly match', players: '6 to 8 a side', hours: 2,
    text: 'Two teams, a toss and as many overs as the clock allows. Two hours fits a full match with a break between innings.',
    dots: [[258, 92, 'bat'], [82, 118, 'bat'], [74, 96, 'bowl'], [296, 100, 'field'], [200, 40, 'field'], [120, 38, 'field'], [276, 46, 'field'], [196, 160, 'field'], [110, 160, 'field'], [282, 156, 'field'], [40, 60, 'field'], [40, 144, 'field']],
  },
  {
    format: 'Net practice', label: 'Net practice', players: '2 to 6 players', hours: 1,
    text: 'One batter, a queue of bowlers and no scoreboard. An hour gives everyone a proper go with bat and ball.',
    dots: [[258, 92, 'bat'], [82, 118, 'wait'], [74, 96, 'bowl'], [54, 96, 'wait'], [36, 96, 'wait'], [180, 150, 'field'], [180, 50, 'field'], [20, 96, 'wait'], [20, 96, 'wait'], [20, 96, 'wait'], [20, 96, 'wait'], [20, 96, 'wait']],
  },
  {
    format: 'Tournament', label: 'Tournament', players: '4 or more teams', hours: 4,
    text: 'Take four hours together and run short matches back to back. The next side pads up while this one plays.',
    dots: [[258, 92, 'bat'], [82, 118, 'bat'], [74, 96, 'bowl'], [296, 100, 'field'], [220, 40, 'field'], [150, 40, 'field'], [220, 160, 'field'], [150, 160, 'field'], [60, 22, 'wait'], [78, 22, 'wait'], [96, 22, 'wait'], [114, 22, 'wait']],
  },
  {
    format: 'Office or party game', label: 'Office or party', players: 'Up to 40 people', hours: 3,
    text: 'Mixed teams, soft rules, everybody bats. Leave the last half hour for photos and cake.',
    dots: [[258, 92, 'bat'], [82, 118, 'bat'], [74, 96, 'bowl'], [296, 100, 'field'], [210, 56, 'field'], [170, 36, 'field'], [250, 40, 'field'], [170, 164, 'field'], [210, 150, 'field'], [126, 150, 'field'], [126, 50, 'field'], [250, 160, 'field']],
  },
]
