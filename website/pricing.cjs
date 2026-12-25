// Rebuilds the price of each plan in every country from purchasing power.
//   node website/pricing.cjs
// Reads the country and currency columns of regional-pricing.csv, then rewrites
// that file (for people and the app stores) and prices.json (for the checkout).
const fs = require("node:fs"),
  path = require("node:path");
const { plans } = require("./plans.cjs");
const currencies = require("./currencies.json"); // Razorpay's list, with decimals.
const at = (name) => path.join(__dirname, name);
const api = "https://api.worldbank.org/v2/";
// What popular apps charge in each country compared with the US.
// Global App Store Price Index by OpenTheRank, CC BY 4.0.
const appPrices =
  "https://opentherank.com/open-data/app-price-index/files/country_index_OpenTheRank.csv";

// 24.99, 199, 1599, 51000: familiar prices close to the exact figure.
function round(value) {
  if (value < 10) return Math.max(0.99, Math.round(value * 2) / 2 - 0.01);
  if (value < 100) return Math.round(value) - 0.01;
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step - (value < 10000 ? 1 : 0);
}
const minor = (value, currency) => {
  const digits = currencies[currency];
  return Math.round((digits ? value : Math.round(value)) * 10 ** digits);
};
const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];

async function load(route) {
  for (let i = 0; ; i++)
    try {
      const res = await fetch(api + route + "format=json&per_page=5000", {
        signal: AbortSignal.timeout(30000),
      });
      return (await res.json())[1];
    } catch (e) {
      if (i === 2) throw e;
    }
}
// Local prices compare what money buys in a country with what it buys in India.
function build(rows, countries, household, gdp, fx, market = {}) {
  const info = Object.fromEntries(
    countries.map((c) => [{ XKX: "XK", CHI: "JE" }[c.id] || c.iso2Code, c]),
  );
  const table = (list) => {
    const out = {};
    for (const r of list)
      if (r.value != null) (out[r.countryiso3code] ||= {})[r.date] = r.value;
    return out;
  };
  const F = table(fx),
    sources = [
      ["Household PPP", table(household)],
      ["GDP PPP", table(gdp)],
    ];
  const full = plans.lifetime.amount / 100;
  const list = rows.map(([code, name, local]) => {
    const id = info[code]?.id,
      rates = (local === "EUR" ? F.EMU : F[id]) || {};
    const row = { code, name, local, group: info[code]?.incomeLevel.id || "HIC" };
    // Rich countries already pay near US prices for apps, or more. PPP alone would
    // undercharge there. Elsewhere PPP stays, because app prices ignore incomes.
    const latest = Object.keys(rates).sort().at(-1),
      india = Object.keys(sources[0][1].IND).sort().at(-1);
    if (market[code] && row.group === "HIC" && (latest || local === "USD")) {
      const usd = market[code] / sources[0][1].IND[india];
      const factor = usd * (local === "USD" ? 1 : rates[latest]);
      return { ...row, factor, usd, basis: "App prices" };
    }
    for (const [source, table] of sources) {
      const year = Object.keys(table[id] || {}).sort().at(-1);
      if (!year || !table.IND[year]) continue;
      const factor = table[id][year] / table.IND[year],
        rate = local === "USD" ? 1 : rates[year] || rates[year - 1];
      // A price is used only if its dollar value is believable. This rejects data
      // published in another currency (Liberia) or from before a redenomination.
      const usd = rate && factor / rate;
      if (usd && usd * full > 3 && usd * full < 35)
        return { ...row, factor, usd, basis: source + " " + year };
    }
    return row;
  });
  const groups = {};
  for (const r of list) if (r.usd) (groups[r.group] ||= []).push(r.usd);
  for (const k in groups) groups[k] = median(groups[k]);
  return list.map((r) => {
    const own = r.usd && r.local in currencies;
    const currency = own ? r.local : "USD",
      usd = r.usd || groups[r.group],
      factor = own ? r.factor : usd;
    const price = {};
    for (const [plan, p] of Object.entries(plans))
      price[plan] =
        r.code === "IN"
          ? p.amount
          : minor(round((p.amount / 100) * factor), currency);
    return { ...r, usd, currency, price, basis: r.basis || "Income group" };
  });
}
function readMarket(csv) {
  const [head, ...lines] = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const columns = head.split(","),
    code = columns.indexOf("country_code"),
    index = columns.indexOf("index_pct_vs_us");
  const market = Object.fromEntries(
    lines.map((l) => l.split(",")).map((c) => [c[code], 1 + Number(c[index]) / 100]),
  );
  if (market.US !== 1 || Object.values(market).some((v) => !(v > 0.2 && v < 2)))
    throw Error("The app price file has changed");
  return market;
}
module.exports = { build, round, readMarket };
if (require.main === module)
  (async () => {
    const year = new Date().getFullYear(),
      dates = `date=${year - 4}:${year}&`;
    const [countries, household, gdp, fx, csv] = await Promise.all([
      load("country?"),
      load(`country/all/indicator/PA.NUS.PRVT.PP?${dates}`),
      load(`country/all/indicator/PA.NUS.PPP?${dates}`),
      load(`country/all/indicator/PA.NUS.FCRF?${dates}`),
      fetch(appPrices, { signal: AbortSignal.timeout(30000) }).then((r) => r.text()),
    ]);
    const rows = fs
      .readFileSync(at("regional-pricing.csv"), "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => line.match(/("[^"]*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "")));
    const result = build(rows, countries, household, gdp, fx, readMarket(csv));
    const show = (r, plan) => {
      const digits = currencies[r.currency];
      return (r.price[plan] / 10 ** digits).toFixed(digits);
    };
    fs.writeFileSync(
      at("regional-pricing.csv"),
      "Country,Name,Local currency,Charged in,Wedding Pass,Lifetime,Basis\n" +
        result
          .map((r) =>
            [r.code, r.name, r.local, r.currency, show(r, "pass"), show(r, "lifetime"), r.basis].join(","),
          )
          .join("\n") +
        "\n",
    );
    fs.writeFileSync(
      at("prices.json"),
      "{\n" +
        result
          .map((r) => `  "${r.code}": ${JSON.stringify({ currency: r.currency, ...r.price })}`)
          .join(",\n") +
        "\n}\n",
    );
    console.log(`${result.length} countries priced`);
  })();
