import { useEffect } from 'react'
import { Booking } from './components/Booking'
import { Hero } from './components/Hero'
import { Lounge } from './components/Lounge'
import { Nav } from './components/Nav'
import { Nets } from './components/Nets'
import { GoodToKnow, Planner, Visit } from './components/Sections'
import { Tour } from './components/Tour'
import { followPointer } from './lib/followPointer'
import { useBooking } from './lib/useBooking'

export function App() {
  const booking = useBooking()
  useEffect(followPointer, [])
  return (
    <>
      <a className="skip" href="#book">Skip to booking</a>
      <Nav />
      <main>
        <Hero booking={booking} />
        <Booking booking={booking} />
        <Tour />
        <Lounge booking={booking} />
        <Nets booking={booking} />
        <Planner booking={booking} />
        <GoodToKnow booking={booking} />
        <Visit />
      </main>
    </>
  )
}
