import { Link } from 'react-router-dom'
import { money, SALE_STATUS, buyerStatus } from '../lib/format'

export default function SaleRow({ sale, forBuyer = false }) {
  return (
    <li>
      <Link to={`/sale/${sale.listing_id}`} className="flex flex-wrap items-center gap-4 bg-[#1c1c1c] border border-[#333] rounded-lg p-3 hover:border-[#cc0000]">
        <span className="w-16 h-16 shrink-0 rounded bg-[#2a2a2a] overflow-hidden flex items-center justify-center text-2xl">
          {sale.image ? <img src={sale.image} alt="" loading="lazy" className="w-full h-full object-cover" /> : '📦'}
        </span>
        <span className="flex-1 min-w-40">
          <span className="block font-bold break-words">{sale.title}</span>
          <span className="block text-sm text-[#f5c518]">{forBuyer ? buyerStatus(sale.status) : SALE_STATUS[sale.status]}</span>
          {!forBuyer && <span className="block text-sm text-[#999]">{sale.seller?.display_name ?? 'Anonymous'} to {sale.buyer?.display_name ?? 'Anonymous'}</span>}
        </span>
        <span className="text-[#f5c518] font-bold">{money(sale.total)}</span>
      </Link>
    </li>
  )
}
