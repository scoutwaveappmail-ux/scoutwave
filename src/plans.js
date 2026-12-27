// Premium plans. Prices are what the app shows: keep them equal to the payment provider's products.
export const YEARLY_DISCOUNT = 5000; // a year costs twelve months less this
export const PLANS = [
  { id: "lite", name: "Scoutwave Lite", week: 1800, month: 4450 },
  { id: "pro", name: "Scoutwave Pro", week: 4999, month: 10500 },
  { id: "plus", name: "Scoutwave Pro Plus", week: 6500, month: 16500 },
];
for (const plan of PLANS) plan.year = plan.month * 12 - YEARLY_DISCOUNT;
export const naira = (n) => "\u20a6" + String(n).replace(/\B(?=(\d{3})+$)/g, ",");

// Coin packs, priced in naira.
export const COIN_PACKS = [
  { coins: 10, price: 1400 },
  { coins: 50, price: 5600 },
  { coins: 120, price: 11200 },
  { coins: 300, price: 21000 },
];
