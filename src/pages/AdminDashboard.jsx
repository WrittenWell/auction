import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import ListingRow from '../components/ListingRow'
import SaleRow from '../components/SaleRow'

export default function AdminDashboard() {
  const { profile, error } = useProfile()

  if (error) return <p className="text-[#999]">Couldn't load your account. Please refresh the page.</p>
  if (profile === undefined) return <p className="text-[#999]">Loading…</p>
  if (profile === null) {
    return <p className="text-[#999]"><Link to="/login" state={{ from: '/admin' }} className="text-[#cc0000] hover:underline">Sign in</Link> to see this page.</p>
  }
  if (profile.role !== 'admin') return <p className="text-[#999]">This page is for admins only.</p>

  return (
    <div className="space-y-12">
      <h1 className="text-4xl font-display uppercase tracking-wide">Admin</h1>
      <OpenSales />
      <Sellers />
      <AllListings />
    </div>
  )
}

// Finished and cancelled sales are still reachable from "All listings"
function OpenSales() {
  const [sales, setSales] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let stale = false
    supabase.from('sales')
      .select('id, listing_id, title, image, total, status, buyer:profiles!buyer_id(display_name), seller:profiles!seller_id(display_name)')
      .not('status', 'in', '(seller_paid,cancelled)')
      .order('created_at')
      .then(({ data, error }) => {
        if (stale) return
        if (error) console.error('Could not load sales:', error)
        setError(Boolean(error))
        setSales(data ?? [])
      })
    return () => { stale = true }
  }, [])

  return (
    <section>
      <h2 className="text-2xl font-display uppercase tracking-wide mb-4">Open sales</h2>
      {error ? <p role="alert" className="text-[#ff5555] text-sm">Couldn't load sales. Please refresh the page.</p>
        : sales === null ? <p className="text-[#999]">Loading…</p>
        : sales.length === 0 ? <p className="text-[#999]">Nothing in progress.</p>
        : <ul className="space-y-3">{sales.map(s => <SaleRow key={s.id} sale={s} />)}</ul>}
    </section>
  )
}

function Sellers() {
  const [sellers, setSellers] = useState(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_sellers')
    if (error) {
      console.error('Could not load sellers:', error)
      setError("Couldn't load sellers. Please refresh the page.")
      return
    }
    setSellers(data)
  }, [])

  useEffect(() => { load() }, [load])

  const change = async (action, sellerEmail) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(action, { seller_email: sellerEmail })
    if (error) {
      console.error('Could not update seller:', error)
      setError("That didn't save. Please try again.")
    } else {
      await load()
    }
    setBusy(false)
    return !error
  }

  const approve = async (e) => {
    e.preventDefault()
    if (await change('approve_seller', email)) setEmail('')
  }

  const remove = (seller) => {
    if (window.confirm(`Stop ${seller.email} from selling? Auctions they already have running will carry on.`)) {
      change('remove_seller', seller.email)
    }
  }

  return (
    <section>
      <h2 className="text-2xl font-display uppercase tracking-wide mb-2">Approved sellers</h2>
      <p className="text-[#999] text-sm mb-4">Only these people can list items. You can approve someone before they register, as long as they sign up with the same email.</p>
      <form onSubmit={approve} className="flex gap-2 max-w-lg mb-4">
        <input type="email" required aria-label="Seller's email" placeholder="Seller's email" value={email} onChange={e => setEmail(e.target.value)}
          className="flex-1 min-w-0 bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        <button type="submit" disabled={busy} className="bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold px-4 py-2 rounded uppercase tracking-wide text-sm">Approve</button>
      </form>
      {error && <p role="alert" className="text-[#ff5555] text-sm mb-4">{error}</p>}
      {sellers === null ? !error && <p className="text-[#999]">Loading…</p>
        : sellers.length === 0 ? <p className="text-[#999]">No approved sellers yet.</p>
        : (
          <ul className="divide-y divide-[#333] max-w-lg">
            {sellers.map(s => (
              <li key={s.email} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="break-words">{s.email}</p>
                  <p className="text-sm text-[#999]">{s.display_name ?? 'Not registered yet'}</p>
                </div>
                <button onClick={() => remove(s)} disabled={busy} className="border border-[#555] rounded px-3 py-1.5 text-sm hover:border-[#cc0000] disabled:opacity-50">Remove</button>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

function AllListings() {
  const [listings, setListings] = useState(null)
  const [error, setError] = useState(null)
  const [cancelling, setCancelling] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('listings')
      .select('id, title, images, starting_price, current_price, bid_count, status, start_time, end_time, reserve_met, extended, seller:profiles!seller_id(display_name), winner:profiles!winner_id(display_name), sale:sales(status)')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) {
      console.error('Could not load listings:', error)
      setError("Couldn't load listings. Please refresh the page.")
      return
    }
    setListings(data)
  }, [])

  useEffect(() => { load() }, [load])

  const cancel = async (listing) => {
    const bids = listing.bid_count > 0 ? ' It already has bids, and nobody will win it.' : ''
    if (!window.confirm(`Cancel "${listing.title}"?${bids} This can't be undone.`)) return
    setCancelling(listing.id)
    setError(null)
    // Only while still active, so a sale that just closed isn't wiped out
    const { data, error } = await supabase.from('listings').update({ status: 'cancelled' })
      .eq('id', listing.id).eq('status', 'active').select('id')
    if (error) console.error('Could not cancel listing:', error)
    if (error || data.length === 0) setError("Couldn't cancel that listing. It may have just closed.")
    await load()
    setCancelling(null)
  }

  return (
    <section>
      <h2 className="text-2xl font-display uppercase tracking-wide mb-4">All listings</h2>
      {error && <p role="alert" className="text-[#ff5555] text-sm mb-4">{error}</p>}
      {listings === null ? !error && <p className="text-[#999]">Loading…</p>
        : listings.length === 0 ? <p className="text-[#999]">No listings yet.</p>
        : (
          <ul className="space-y-3">
            {listings.map(l => <ListingRow key={l.id} listing={l} busy={cancelling === l.id} canCancel onCancel={() => cancel(l)} />)}
          </ul>
        )}
    </section>
  )
}
