const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const site = require("../website/server.cjs");
module.exports = async function checkout(device, key) {
  const id = "rzp_test_123",
    secret = "mock";
  assert.throws(() => site({ id: "rzp_live_dummy" }));
  let payment = {
    id: "pay_1",
    amount: 49900,
    currency: "INR",
    status: "captured",
    order_id: "order_1",
    amount_refunded: 0,
  };
  const server = site({
    key,
    id,
    secret,
    request: async (endpoint, data) => {
      if (endpoint === "orders") {
        assert.equal(data.amount, 49900);
        assert.equal(data.currency, "INR");
        assert.deepEqual(Object.keys(data).sort(), [
          "amount",
          "currency",
          "receipt",
        ]);
        return { id: "order_1", ...data };
      }
      assert.equal(endpoint, "payments/pay_1");
      return payment;
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const post = (route, data) =>
      fetch(origin + route, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    assert.equal((await post("/order", { device: "bad" })).status, 400);
    const order = await (await post("/order", { device, amount: 1 })).json();
    assert.equal(order.amount, 49900);
    const receipt = {
      token: order.token,
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: crypto
        .createHmac("sha256", secret)
        .update("order_1|pay_1")
        .digest("hex"),
    };
    assert.equal(
      (
        await post("/verify", {
          ...receipt,
          razorpay_signature: "0".repeat(64),
        })
      ).status,
      403,
    );
    assert.equal(
      (await post("/verify", { ...receipt, razorpay_order_id: "order_2" }))
        .status,
      400,
    );
    for (const diff of [
      { status: "authorized" },
      { amount: 1 },
      { currency: "USD" },
      { amount_refunded: 49900 },
      { order_id: "order_2" },
    ]) {
      const original = payment;
      payment = { ...payment, ...diff };
      assert.equal((await post("/verify", receipt)).status, 409);
      payment = original;
    }
    const result = await post("/verify", receipt);
    assert.equal(result.status, 200);
    return (await result.json()).proof;
  } finally {
    server.close();
  }
};
