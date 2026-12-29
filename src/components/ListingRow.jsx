import { Link } from 'react-router-dom'
import { money, SALE_STATUS } from '../lib/format'

const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

// What to show for each stage of an auction
function describe(l) {
  const now = new Date()
  const winner = l.winner?.display_name ?? 'Anonymous'
  if (l.status === 'sold') return { label: 'Sold', color: 'text-[#5fd35f]', detail: `Sold to ${winner}${l.sale ? ` · ${SALE_STATUS[l.sale.status]}` : ''}` }
  if (l.status === 'cancelled') return { label: 'Cancelled', color: 'text-[#999]', detail: '' }
  if (l.status === 'ended') return { label: 'Not sold', color: 'text-[#999]', detail: l.bid_count ? "The reserve wasn't met" : 'No bids' }
  if (l.status === 'draft') return { label: 'Draft', color: 'text-[#999]', detail: '' }
  if (new Date(l.end_time) <= now) return { label: 'Closing', color: 'text-[#f5c518]', detail: 'Working out the result' }
  if (new Date(l.start_time) > now) return { label: 'Upcoming', color: 'text-[#f5c518]', detail: `Starts ${when(l.start_time)}`, running: true }
  return {
    label: 'Live', color: 'text-[#ff5555]', running: true,
    detail: `Ends ${when(l.end_time)}${l.extended ? ' · Final extension' : ''}${l.bid_count > 0 && !l.reserve_met ? ' · Reserve not met' : ''}`,
  }
}

const actionClass = 'border border-[#555] rounded px-3 py-1.5 hover:border-white'

// isOwner shows Edit and Relist when they apply. canCancel only applies while
// the auction is upcoming or live.
export default function ListingRow({ listing, busy, isOwner = false, canCancel = false, onCancel }) {
  const { label, color, detail, running } = describe(listing)

  return (
    <li className="flex flex-wrap items-center gap-4 bg-[#1c1c1c] border border-[#333] rounded-lg p-3">
      <div className="w-16 h-16 shrink-0 rounded bg-[#2a2a2a] overflow-hidden flex items-center justify-center text-2xl">
        {listing.images?.[0] ? <img src={listing.images[0]} alt="" loading="lazy" className="w-full h-full object-cover" /> : '📦'}
      </div>
      <div className="flex-1 min-w-40">
        <Link to={`/listing/${listing.id}`} className="font-bold hover:underline break-words">{listing.title}</Link>
        <p className="text-sm text-[#999]"><span className={`font-bold ${color}`}>{label}</span>{detail && ` · ${detail}`}</p>
        {listing.seller && <p className="text-sm text-[#999]">Seller: {listing.seller.display_name ?? 'Anonymous'}</p>}
      </div>
      <div className="text-right">
        <p className="text-[#f5c518] font-bold">{money(listing.current_price ?? listing.starting_price)}</p>
        <p className="text-sm text-[#999]">{listing.bid_count} bid{listing.bid_count !== 1 && 's'}</p>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
          {listing.sale && <Link to={`/sale/${listing.id}`} className={actionClass}>View sale</Link>}
          <Link to={`/proof/${listing.id}`} className={actionClass}>Proof</Link>
          {isOwner && running && <Link to={`/sell/edit/${listing.id}`} className={actionClass}>Edit</Link>}
          {isOwner && ['ended', 'cancelled'].includes(listing.status) && <Link to={`/sell/new?from=${listing.id}`} className={actionClass}>Relist</Link>}
          {canCancel && running && (
            <button onClick={onCancel} disabled={busy} className="border border-[#555] rounded px-3 py-1.5 hover:border-[#cc0000] disabled:opacity-50">
              {busy ? 'Cancelling…' : 'Cancel'}
            </button>
          )}
      </div>
    </li>
  )
}
