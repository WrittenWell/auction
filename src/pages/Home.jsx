import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import CountdownTimer from '../components/CountdownTimer'

// Upcoming and finished auctions are worked out from their times, because a
// listing stays 'active' in the database from when it is published.
function listingsQuery(filter) {
  const now = new Date().toISOString()
  const query = supabase
    .from('listings')
    .select('id, title, description, images, current_price, starting_price, start_time, end_time, extended, status, bid_count, seller:profiles!seller_id(display_name)')

  if (filter === 'upcoming') {
    return query.eq('status', 'active').gt('start_time', now).order('start_time', { ascending: true })
  }
  if (filter === 'ended') {
    return query
      .or(`status.in.(ended,sold),and(status.eq.active,end_time.lte."${now}")`)
      .order('end_time', { ascending: false })
  }
  return query
    .eq('status', 'active')
    .lte('start_time', now)
    .gt('end_time', now)
    .order('end_time', { ascending: true })
}

export default function Home() {
  const [listings, setListings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState('active')

  useEffect(() => {
    let stale = false // ignore a slow response after switching tabs

    const fetchListings = async () => {
      setLoading(true)
      const { data, error } = await listingsQuery(filter)
      if (stale) return
      if (error) console.error('Could not load listings:', error)
      setError(Boolean(error))
      setListings(data || [])
      setLoading(false)
    }

    fetchListings()
    return () => { stale = true }
  }, [filter])

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-4xl font-display uppercase tracking-wide mb-1">
          <span className="text-[#cc0000]">Live</span> Auctions
        </h1>
        <p className="text-[#999]">Handpicked weird and wonderful stuff from the punk rock community</p>
      </div>

      <div className="flex gap-2 mb-6">
        {['active', 'upcoming', 'ended'].map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-1.5 rounded text-sm font-semibold uppercase tracking-wide transition-colors ${
              filter === f
                ? 'bg-[#cc0000] text-white'
                : 'bg-[#1c1c1c] text-[#999] hover:text-white border border-[#333]'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="bg-[#1c1c1c] rounded-lg h-72 animate-pulse border border-[#333]" />
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-24 text-[#999]">
          <p className="text-xl">Couldn't load auctions.</p>
          <p className="text-sm mt-2">Please refresh the page to try again.</p>
        </div>
      ) : listings.length === 0 ? (
        <div className="text-center py-24 text-[#555]">
          <p className="text-5xl mb-4">🤘</p>
          <p className="text-xl">No {filter} auctions right now.</p>
          <p className="text-sm mt-2">Check back soon or list something yourself.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {listings.map(listing => (
            <ListingCard key={listing.id} listing={listing} filter={filter} />
          ))}
        </div>
      )}
    </div>
  )
}

function ListingCard({ listing, filter }) {
  const price = listing.current_price || listing.starting_price
  const image = listing.images?.[0]

  return (
    <Link to={`/listing/${listing.id}`} className="group bg-[#1c1c1c] border border-[#333] rounded-lg overflow-hidden hover:border-[#cc0000] transition-colors block">
      <div className="aspect-square bg-[#2a2a2a] overflow-hidden">
        {image ? (
          <img src={image} alt={listing.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#444] text-5xl">📦</div>
        )}
      </div>
      <div className="p-4">
        <h3 className="font-bold text-white truncate mb-1">{listing.title}</h3>
        <p className="text-[#999] text-sm truncate mb-3">{listing.description}</p>
        <div className="flex items-end justify-between">
          <div>
            <p className="text-[#999] text-xs uppercase tracking-wide">{!listing.bid_count ? 'Starting bid' : listing.status === 'sold' ? 'Sold for' : filter === 'ended' ? 'Highest bid' : 'Current bid'}</p>
            <p className="text-[#f5c518] font-black text-xl">${Number(price).toLocaleString()}</p>
            <p className="text-[#555] text-xs">{listing.bid_count || 0} bid{listing.bid_count !== 1 ? 's' : ''}</p>
          </div>
          {filter === 'ended' && listing.status !== 'active' && (
            <p className={`text-sm font-bold uppercase ${listing.status === 'sold' ? 'text-[#5fd35f]' : 'text-[#999]'}`}>
              {listing.status === 'sold' ? 'Sold' : 'Not sold'}
            </p>
          )}
          {filter !== 'ended' && (
            <div className="text-right">
              <p className="text-[#999] text-xs uppercase tracking-wide mb-0.5">{filter === 'upcoming' ? 'Starts in' : listing.extended ? 'Final extension' : 'Ends in'}</p>
              {filter === 'upcoming'
                ? <CountdownTimer endTime={listing.start_time} compact doneLabel="Open now" />
                : <CountdownTimer endTime={listing.end_time} compact />}
            </div>
          )}
        </div>
      </div>
    </Link>
  )
}
