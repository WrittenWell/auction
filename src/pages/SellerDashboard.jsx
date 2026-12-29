import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import ListingRow from '../components/ListingRow'

export default function SellerDashboard() {
  const { profile, error } = useProfile()

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-4xl font-display uppercase tracking-wide">My <span className="text-[#cc0000]">Listings</span></h1>
        {profile && profile.role !== 'bidder' && (
          <Link to="/sell/new" className="bg-[#cc0000] hover:bg-red-700 text-white font-bold px-4 py-2 rounded uppercase tracking-wide text-sm">List an item</Link>
        )}
      </div>
      {error ? <p className="text-[#999]">Couldn't load your account. Please refresh the page.</p>
        : profile === undefined ? <p className="text-[#999]">Loading…</p>
        : profile === null ? <p className="text-[#999]"><Link to="/login" state={{ from: '/sell' }} className="text-[#cc0000] hover:underline">Sign in</Link> to see your listings.</p>
        : profile.role === 'bidder' ? <p className="text-[#999]">Your account can bid, but only approved sellers can list items.</p>
        : <Listings sellerId={profile.id} />}
    </div>
  )
}

function Listings({ sellerId }) {
  const [listings, setListings] = useState(null)
  const [error, setError] = useState(null)
  const [cancelling, setCancelling] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('listings')
      .select('id, title, images, starting_price, current_price, bid_count, status, start_time, end_time, reserve_met, extended, winner:profiles!winner_id(display_name), sale:sales(status)')
      .eq('seller_id', sellerId)
      .order('created_at', { ascending: false })
    if (error) {
      console.error('Could not load listings:', error)
      setError("Couldn't load your listings. Please refresh the page.")
      return
    }
    setListings(data)
  }, [sellerId])

  useEffect(() => { load() }, [load])

  const cancel = async (listing) => {
    if (!window.confirm(`Cancel "${listing.title}"? This can't be undone.`)) return
    setCancelling(listing.id)
    setError(null)
    const { error } = await supabase.from('listings').update({ status: 'cancelled' }).eq('id', listing.id)
    if (error) {
      console.error('Could not cancel listing:', error)
      // P0001: someone bid in the meantime, so the database refused
      setError(error.code === 'P0001' ? "This item now has a bid, so it can't be cancelled." : "Couldn't cancel that listing. Please try again.")
    }
    await load()
    setCancelling(null)
  }

  return (
    <>
      {error && <p role="alert" className="text-[#ff5555] mb-4">{error}</p>}
      {listings === null ? !error && <p className="text-[#999]">Loading…</p>
        : listings.length === 0 ? <p className="text-[#999]">You haven't listed anything yet.</p>
        : (
          <ul className="space-y-3">
            {listings.map(l => <ListingRow key={l.id} listing={l} busy={cancelling === l.id} isOwner canCancel={l.bid_count === 0} onCancel={() => cancel(l)} />)}
          </ul>
        )}
    </>
  )
}
