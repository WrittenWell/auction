import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })
    setLoading(false)
    if (error) { setError(error.message); return }
    setSent(true)
  }

  return (
    <div className="max-w-sm mx-auto pt-12">
      <h1 className="text-3xl font-black uppercase tracking-tight mb-6" style={{ fontFamily: 'Impact, Arial Black, sans-serif' }}>
        Forgot <span className="text-[#cc0000]">Password</span>
      </h1>
      {sent ? (
        <p className="text-[#999]">
          If <span className="text-white break-words">{email}</span> has an account, we've sent it a link to set a new password. Check your spam folder if it doesn't arrive.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm text-[#999] mb-1">Email</label>
            <input id="email" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
              className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
          </div>
          {error && <p role="alert" className="text-[#ff5555] text-sm">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2 rounded uppercase tracking-wide transition-colors">
            {loading ? 'Sending…' : 'Email me a link'}
          </button>
        </form>
      )}
      <p className="text-sm mt-4 text-center"><Link to="/login" className="text-[#cc0000] hover:underline">Back to sign in</Link></p>
    </div>
  )
}
