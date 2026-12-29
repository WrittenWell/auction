export const money = n => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export const SALE_STATUS = {
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid, ready to ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  seller_paid: 'Seller paid',
  cancelled: 'Sale cancelled',
}

// Buyers don't need to know when the seller gets paid
export const buyerStatus = status => SALE_STATUS[status === 'seller_paid' ? 'delivered' : status]
