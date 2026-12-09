export type FulfillmentType = 'pickup' | 'delivery';
export type PaymentMethod = 'cash' | 'transfer';
export type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'ready_for_pickup' | 'out_for_delivery' | 'completed' | 'cancelled';

export type CartItem = { productId: string; quantity: number };
export type CheckoutRequest = {
  customerName: string;
  phone: string;
  fulfillment: FulfillmentType;
  address?: string;
  area?: string;
  paymentMethod: PaymentMethod;
  transferReference?: string;
  items: CartItem[];
};
