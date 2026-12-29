import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import SaleRow from '../components/SaleRow'

export default function Purchases() {
  const { profile, error: profileError } = useProfile()
  const [sales, setSales] = useState(null)
  const [error, setError] = useState(false)
  const userId = profile?.id

  useEffect(() => {
    if (!userId) return
    let stale = false
    supabase.from('sales').select('id, listing_id, title, image, total, status')
      .eq('buyer_id', userId).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (stale) return
        if (error) console.error('Could not load purchases:', error)
        setError(Boolean(error))
        setSales(data ?? [])
      })
    return () => { stale = true }
  }, [userId])

  return (
    <div>
      <h1 className="text-4xl font-display uppercase tracking-wide mb-6">My <span className="text-[#cc0000]">Purchases</span></h1>
      {error || profileError ? <p className="text-[#999]">Couldn't load your purchases. Please refresh the page.</p>
        : profile === null ? <p className="text-[#999]"><Link to="/login" state={{ from: '/purchases' }} className="text-[#cc0000] hover:underline">Sign in</Link> to see your purchases.</p>
        : sales === null ? <p className="text-[#999]">Loading…</p>
        : sales.length === 0 ? <p className="text-[#999]">You haven't won anything yet.</p>
        : <ul className="space-y-3">{sales.map(s => <SaleRow key={s.id} sale={s} forBuyer />)}</ul>}
    </div>
  )
}
