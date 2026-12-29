import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'
import ListingDetail from './pages/ListingDetail'
import Login from './pages/Login'
import Register from './pages/Register'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import SellerDashboard from './pages/SellerDashboard'
import AdminDashboard from './pages/AdminDashboard'
import CreateListing from './pages/CreateListing'
import Proof from './pages/Proof'
import Purchases from './pages/Purchases'
import Sale from './pages/Sale'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="listing/:id" element={<ListingDetail />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="sell" element={<SellerDashboard />} />
        <Route path="sell/new" element={<CreateListing />} />
        <Route path="sell/edit/:id" element={<CreateListing />} />
        <Route path="proof/:id" element={<Proof />} />
        <Route path="purchases" element={<Purchases />} />
        <Route path="sale/:id" element={<Sale />} />
        <Route path="admin" element={<AdminDashboard />} />
      </Route>
    </Routes>
  )
}
