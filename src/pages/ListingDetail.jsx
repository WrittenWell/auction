import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import { money } from '../lib/format'
import CountdownTimer from '../components/CountdownTimer'

const REFRESH_MS = 4000
const MIN_INCREMENT = 1 // keep in step with validate_bid() in supabase-schema.sql
const CONDITION_LABELS = { new: 'New', like_new: 'Like new', good: 'Good', fair: 'Fair', for_parts: 'For parts / not working' }

// Keyed by id so moving between listings starts fresh
export default function ListingDetail() {
  const { id } = useParams()
  return <Listing key={id} id={id} />
}

function Listing({ id }) {
  const { profile } = useProfile()
  const [listing, setListing] = useState(undefined) // null = not found
  const [loadError, setLoadError] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from('listings')
      .select('id, seller_id, title, description, images, category, condition, starting_price, current_price, bid_count, status, start_time, end_time, reserve_met, extended, shipping_price, winner_id, seller:profiles!seller_id(display_name), winner:profiles!winner_id(display_name), bids(id, bidder_id, amount, created_at, bidder:profiles!bidder_id(display_name))')
      .eq('id', id)
      .order('amount', { referencedTable: 'bids', ascending: false })
      .limit(10, { referencedTable: 'bids' })
      .maybeSingle()
    if (error && error.code !== '22P02') { // 22P02: the id in the address isn't a valid id
      console.error('Could not load listing:', error)
      setLoadError(true)
      return
    }
    setLoadError(false)
    setListing(data ?? null)
  }, [id])

  useEffect(() => {
    refresh()
    const clock = setInterval(() => setNow(Date.now()), 1000)
    const poll = setInterval(() => { if (!document.hidden) refresh() }, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(clock)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [refresh])

  if (listing === undefined) {
    return <p className="text-[#999]">{loadError ? "Couldn't load this auction. Trying again…" : 'Loading…'}</p>
  }
  if (listing === null) {
    return (
      <div className="text-center py-24 text-[#999]">
        <p className="text-xl mb-2">We can't find that auction.</p>
        <Link to="/" className="text-[#cc0000] hover:underline">See all auctions</Link>
      </div>
    )
  }

  const upcoming = listing.status === 'active' && new Date(listing.start_time) > now
  const open = listing.status === 'active' && !upcoming && new Date(listing.end_time) > now
  const hasBids = listing.bid_count > 0

  return (
    <div className="grid md:grid-cols-2 gap-8">
      <Photos images={listing.images ?? []} title={listing.title} />

      <div className="min-w-0">
        <h1 className="text-3xl font-black break-words mb-1">{listing.title}</h1>
        <p className="text-[#999] text-sm mb-6">
          Sold by {listing.seller?.display_name ?? 'Anonymous'}
          {listing.condition && ` · ${CONDITION_LABELS[listing.condition]}`}
          {listing.category && ` · ${listing.category}`}
        </p>

        <section className="bg-[#1c1c1c] border border-[#333] rounded-lg p-5 mb-6">
          {open && listing.extended && (
            <div className="bg-[#cc0000] text-white rounded px-4 py-3 mb-4">
              <p className="font-display uppercase tracking-wide text-xl">Final Extension</p>
              <p className="text-sm">A late bid added 30 minutes. The auction ends for good when the timer runs out.</p>
            </div>
          )}
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <div>
              <p className="text-[#999] text-xs uppercase tracking-wide">
                {!hasBids ? 'Starting bid' : listing.status === 'sold' ? 'Sold for' : open ? 'Current bid' : 'Highest bid'}
              </p>
              <p className="text-[#f5c518] font-black text-3xl">{money(listing.current_price ?? listing.starting_price)}</p>
              <p className="text-[#999] text-sm">
                {listing.bid_count} bid{listing.bid_count !== 1 && 's'}
                {open && !listing.reserve_met && ' · Reserve not met'}
              </p>
              {listing.shipping_price != null && (
                <p className="text-[#999] text-sm">
                  {Number(listing.shipping_price) ? `+ ${money(listing.shipping_price)} shipping` : 'Free shipping'}, US only
                </p>
              )}
            </div>
            {(upcoming || open) && (
              <div>
                <p className="text-[#999] text-xs uppercase tracking-wide mb-1">{upcoming ? 'Starts in' : listing.extended ? 'Final end in' : 'Ends in'}</p>
                <CountdownTimer key={upcoming ? 'start' : 'end'} endTime={upcoming ? listing.start_time : listing.end_time} />
              </div>
            )}
          </div>

          {upcoming && <p className="text-[#999]">Bidding opens {new Date(listing.start_time).toLocaleString()}.</p>}
          {!upcoming && !open && <Result listing={listing} userId={profile?.id} />}
          {open && <BidArea listing={listing} profile={profile} onChange={refresh} />}
          {loadError && <p className="text-[#ff5555] text-sm mt-3">Connection trouble. This price may be out of date.</p>}
        </section>

        {listing.description && (
          <section className="mb-6">
            <h2 className="font-bold mb-2">Description</h2>
            <p className="text-[#bbb] whitespace-pre-wrap break-words">{listing.description}</p>
          </section>
        )}

        {hasBids && (
          <section>
            <h2 className="font-bold mb-2">Latest bids</h2>
            <ul className="divide-y divide-[#333] text-sm">
              {listing.bids.map(bid => (
                <li key={bid.id} className="flex justify-between gap-4 py-2">
                  <span className="text-[#bbb] truncate">
                    {bid.bidder_id === profile?.id ? 'You' : bid.bidder?.display_name ?? 'Anonymous'}
                  </span>
                  <span className="shrink-0">
                    <span className="text-[#999] mr-3">{new Date(bid.created_at).toLocaleString()}</span>
                    <span className="font-bold">{money(bid.amount)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

function Result({ listing, userId }) {
  const isSeller = userId === listing.seller_id
  const winner = listing.winner?.display_name ?? 'Anonymous'
  let message

  if (listing.status === 'cancelled') {
    message = 'This listing was cancelled.'
  } else if (listing.status === 'active') {
    message = 'Bidding has closed. The result will be here within a minute or so.'
  } else if (listing.status === 'sold') {
    if (userId && userId === listing.winner_id) {
      return (
        <>
          <p className="text-[#5fd35f] font-bold mb-3">You won this auction!</p>
          <SaleLink id={listing.id}>View your purchase</SaleLink>
        </>
      )
    }
    message = isSeller ? `Your item sold to ${winner}.` : `Sold to ${winner}.`
  } else if (listing.bid_count > 0) {
    message = "Not sold. The reserve price wasn't met."
  } else {
    message = 'This auction ended with no bids.'
  }
  return (
    <>
      <p className="text-white font-bold break-words">{message}</p>
      {isSeller && listing.status === 'sold' && <div className="mt-3"><SaleLink id={listing.id}>View sale</SaleLink></div>}
    </>
  )
}

function SaleLink({ id, children }) {
  return (
    <Link to={`/sale/${id}`} className="inline-block bg-[#cc0000] hover:bg-red-700 text-white font-bold px-5 py-2 rounded uppercase tracking-wide text-sm transition-colors">
      {children}
    </Link>
  )
}

function BidArea({ listing, profile, onChange }) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const minimum = listing.current_price === null
    ? Number(listing.starting_price)
    : Number(listing.current_price) + MIN_INCREMENT

  if (profile === undefined) return null
  if (profile === null) {
    return (
      <p className="text-[#999]">
        <Link to="/login" state={{ from: `/listing/${listing.id}` }} className="text-[#cc0000] hover:underline">Sign in</Link> to place a bid.
      </p>
    )
  }
  if (profile.id === listing.seller_id) return <p className="text-[#999]">This is your listing, so you can't bid on it.</p>

  const winning = listing.bids[0]?.bidder_id === profile.id
  const outbid = !winning && listing.bids.some(b => b.bidder_id === profile.id)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const { error } = await supabase.from('bids').insert({ listing_id: listing.id, bidder_id: profile.id, amount })
    if (error) {
      console.error('Bid failed:', error)
      // P0001 is a message written for bidders in validate_bid()
      setError(error.code === 'P0001' ? error.message : "Your bid didn't go through. Please try again.")
    } else {
      setAmount('')
    }
    await onChange()
    setSaving(false)
  }

  return (
    <form onSubmit={handleSubmit}>
      {winning && <p className="text-[#5fd35f] font-bold mb-3">You're the highest bidder.</p>}
      {outbid && <p className="text-[#ff5555] font-bold mb-3">You've been outbid.</p>}
      <label htmlFor="bid" className="block text-sm text-[#999] mb-1">Your bid ({money(minimum)} or more)</label>
      <div className="flex gap-2">
        <input id="bid" type="number" required min={minimum.toFixed(2)} max="99999999" step="0.01" value={amount} onChange={e => setAmount(e.target.value)}
          className="flex-1 min-w-0 bg-[#111] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        <button type="submit" disabled={saving}
          className="bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold px-5 py-2 rounded uppercase tracking-wide transition-colors">
          {saving ? 'Bidding…' : 'Place bid'}
        </button>
      </div>
      {error && <p role="alert" className="text-[#ff5555] text-sm mt-2">{error}</p>}
      <p className="text-[#999] text-xs mt-2">
        Bids can't be taken back.
        {!listing.extended && ' A bid in the last 5 minutes extends the auction by 30 minutes, one time only.'}
      </p>
    </form>
  )
}

function Photos({ images, title }) {
  const [selected, setSelected] = useState(0)

  return (
    <div className="min-w-0">
      <div className="aspect-square bg-[#1c1c1c] border border-[#333] rounded-lg overflow-hidden flex items-center justify-center">
        {images.length > 0
          ? <img src={images[selected]} alt={title} className="w-full h-full object-contain" />
          : <span className="text-7xl" aria-hidden="true">📦</span>}
      </div>
      {images.length > 1 && (
        <div className="grid grid-cols-5 gap-2 mt-2">
          {images.map((src, i) => (
            <button key={src} onClick={() => setSelected(i)} aria-label={`Show photo ${i + 1}`} aria-pressed={i === selected}
              className={`aspect-square rounded overflow-hidden border-2 ${i === selected ? 'border-[#cc0000]' : 'border-[#333] hover:border-[#999]'}`}>
              <img src={src} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
