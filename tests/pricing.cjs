const assert = require("node:assert/strict");
const { build, round, readMarket } = require("../website/pricing.cjs");
const { plans } = require("../website/plans.cjs");
const prices = require("../website/prices.json"),
  currencies = require("../website/currencies.json");
// The saved prices still match the plans, and Razorpay can charge every one.
assert.equal(Object.keys(prices).length, 218);
for (const [code, p] of Object.entries(prices)) {
  const digits = currencies[p.currency];
  assert.ok(Number.isInteger(digits), code + " currency");
  for (const plan of Object.keys(plans)) {
    assert.ok(Number.isInteger(p[plan]) && p[plan] > 0, code);
    // Card networks need three-decimal amounts to end in zero.
    if (digits === 3) assert.equal(p[plan] % 10, 0, code);
  }
  assert.ok(p.pass * 2 < p.lifetime, code + " pass is less than half of lifetime");
  if (p.currency === "USD") assert.ok(p.lifetime > 300 && p.lifetime < 3500, code);
}
for (const [plan, { amount }] of Object.entries(plans))
  assert.equal(prices.IN[plan], amount, "Run node website/pricing.cjs");
assert.deepEqual([4.61, 25.15, 189.4, 1644.9, 127422].map(round), [4.49, 24.99, 189, 1599, 130000]);

// Unusable data must never become a price.
const country = (id, iso2Code, level = "LIC") => ({ id, iso2Code, incomeLevel: { id: level } });
const value = (countryiso3code, value, date = "2025") => ({ countryiso3code, value, date });
const rows = [
  ["IN", "India", "INR"],
  ["LR", "Published in dollars", "LRD"],
  ["ZW", "Now uses dollars", "USD"],
  ["VN", "Last year's rate", "VND"],
  ["NP", "GDP only", "NPR"],
  ["AR", "Not on Razorpay", "ARS"],
  ["ZZ", "No data", "XXX"],
];
const out = Object.fromEntries(
  build(
    rows,
    [country("IND", "IN", "LMC"), country("LBR", "LR"), country("ZWE", "ZW"), country("VNM", "VN"), country("NPL", "NP"), country("ARG", "AR"), country("ZZZ", "ZZ")],
    [value("IND", 20), value("LBR", 0.5), value("ZWE", 14), value("VNM", 7200)],
    [value("IND", 20), value("NPL", 34), value("ARG", 570)],
    [value("IND", 87), value("LBR", 191), value("ZWE", 14), value("VNM", 24000, "2024"), value("NPL", 139), value("ARG", 1250)],
  ).map((r) => [r.code, r]),
);
assert.deepEqual(out.IN.price, { pass: 19900, lifetime: 49900 });
for (const code of ["LR", "ZW", "ZZ"]) {
  assert.equal(out[code].basis, "Income group");
  assert.equal(out[code].currency, "USD");
  assert.ok(out[code].price.lifetime > 300 && out[code].price.lifetime < 3500);
}
assert.deepEqual([out.VN.currency, out.VN.price.lifetime], ["VND", 180000]);
assert.deepEqual([out.NP.currency, out.NP.basis], ["NPR", "GDP PPP 2025"]);
assert.equal(out.AR.currency, "USD");
// App prices steer rich countries only, and a changed file stops the update.
const steer = (level) =>
  build(
    [["IN", "India", "INR"], ["GB", "Britain", "GBP"]],
    [country("IND", "IN", "LMC"), country("GBR", "GB", level)],
    [value("IND", 20), value("GBR", 0.7)],
    [value("IND", 20)],
    [value("IND", 87), value("GBR", 0.76)],
    readMarket("\uFEFFcountry_code,index_pct_vs_us\nUS,0\nGB,25\nIN,-27\n"),
  );
assert.deepEqual([steer("HIC")[1].price.lifetime, steer("HIC")[1].basis], [2399, "App prices"]);
assert.equal(steer("UMC")[1].basis, "Household PPP 2025");
assert.equal(steer("HIC")[0].price.lifetime, 49900);
assert.throws(() => readMarket("country,index\nUS,0"));
console.log("Country price checks passed");
