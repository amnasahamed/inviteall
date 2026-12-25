// The only place prices and durations live. Amounts are in paise.
const plans = {
  pass: { name: "Wedding Pass", amount: 19900, days: 90 },
  lifetime: { name: "Lifetime", amount: 49900, days: 0 },
};
const currency = "INR";
module.exports = { plans, currency };
