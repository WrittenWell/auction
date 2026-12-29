import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import ProofFiles from '../components/ProofFiles'

export default function Proof() {
  const { id } = useParams()
  const { profile } = useProfile()
  const [listing, setListing] = useState(undefined) // null = not found
  const [error, setError] = useState(false)

  useEffect(() => {
    let stale = false
    supabase.from('listings').select('id, title, seller_id, bid_count').eq('id', id).maybeSingle()
      .then(({ data, error }) => {
        if (stale) return
        const failed = error && error.code !== '22P02' // 22P02: not a valid id
        if (failed) console.error('Could not load listing:', error)
        setError(Boolean(failed))
        setListing(data ?? null)
      })
    return () => { stale = true }
  }, [id])

  if (error) return <p className="text-[#999]">Couldn't load this item. Please refresh the page.</p>
  if (profile === undefined || listing === undefined) return <p className="text-[#999]">Loading…</p>
  const isSeller = listing && profile?.id === listing.seller_id
  if (!listing || (!isSeller && profile?.role !== 'admin')) {
    return <p className="text-[#999]">Only an item's seller can see its proof. <Link to="/login" state={{ from: `/proof/${id}` }} className="text-[#cc0000] hover:underline">Sign in</Link></p>
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-display uppercase tracking-wide mb-2">Proof of <span className="text-[#cc0000]">Authenticity</span></h1>
      <p className="mb-4"><Link to={`/listing/${listing.id}`} className="font-bold hover:underline break-words">{listing.title}</Link></p>
      <p className="text-[#999] text-sm mb-6">
        Add anything that shows the item is real, such as a photo of the signing or a letter from the band.
        Only the seller and the site's admins can see these files. They can't be removed once the item has a bid.
      </p>
      <ProofFiles sellerId={listing.seller_id} listingId={listing.id} canAdd={isSeller} canRemove={isSeller && listing.bid_count === 0} />
    </div>
  )
}
