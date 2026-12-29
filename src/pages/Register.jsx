import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function Register() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [checkEmail, setCheckEmail] = useState(false)
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo: window.location.origin } })
    if (error) { setError(error.message); setLoading(false); return }
    // No session means Supabase is waiting for them to confirm their email
    if (!data.session) { setCheckEmail(true); setLoading(false); return }
    navigate('/')
  }

  if (checkEmail) {
    return (
      <div className="max-w-sm mx-auto pt-12">
        <h1 className="text-3xl font-black uppercase tracking-tight mb-4" style={{ fontFamily: 'Impact, Arial Black, sans-serif' }}>
          Check your <span className="text-[#cc0000]">Email</span>
        </h1>
        <p className="text-[#999]">
          We sent a confirmation link to <span className="text-white break-words">{email}</span>. Click it to finish creating your account.
        </p>
        <p className="text-[#666] text-sm mt-4">
          Nothing after a few minutes? Check your spam folder. If you already have an account, <Link to="/login" className="text-[#cc0000] hover:underline">sign in</Link> instead.
        </p>
      </div>
    )
  }

  return (
    <div className="max-w-sm mx-auto pt-12">
      <h1 className="text-3xl font-black uppercase tracking-tight mb-2" style={{ fontFamily: 'Impact, Arial Black, sans-serif' }}>
        Join the <span className="text-[#cc0000]">Market</span>
      </h1>
      <p className="text-[#666] text-sm mb-6">Create an account to bid on items</p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm text-[#999] mb-1">Display Name</label>
          <input type="text" required value={displayName} onChange={e => setDisplayName(e.target.value)}
            placeholder="How you'll appear to others"
            className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm text-[#999] mb-1">Email</label>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
            className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm text-[#999] mb-1">Password</label>
          <input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)}
            className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        </div>
        {error && <p className="text-[#cc0000] text-sm">{error}</p>}
        <button type="submit" disabled={loading}
          className="w-full bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2 rounded uppercase tracking-wide transition-colors">
          {loading ? 'Creating account…' : 'Create Account'}
        </button>
      </form>
      <p className="text-[#666] text-sm mt-4 text-center">
        Already have an account? <Link to="/login" className="text-[#cc0000] hover:underline">Sign in</Link>
      </p>
    </div>
  )
}
