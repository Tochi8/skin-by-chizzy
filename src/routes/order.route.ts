import { Router } from "express";
import pool from "../database/pool.js";
import Decimal from "decimal.js";

const router = Router();

router.post("/", async (req, res) => {
  const body = req.body;

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({
      success: false,
      message: "Invalid request body"
    });
    return;
  }

  const {
    customer_name,
    customer_phone,
    delivery_address,
    items
  } = body;

  if (
    typeof customer_name !== "string" ||
    customer_name.trim() === "" ||
    typeof customer_phone !== "string" ||
    customer_phone.trim() === "" ||
    typeof delivery_address !== "string" ||
    delivery_address.trim() === ""
  ) {
    res.status(400).json({
      success: false,
      message: "Customer name, phone and delivery address are required"
    });
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({
      success: false,
      message: "Order must contain at least one product"
    });
    return;
  }

  const productIds = new Set<string>();

  for (const item of items) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.product_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.product_id) ||
      !Number.isInteger(item.quantity) ||
      item.quantity <= 0
    ) {
      res.status(400).json({
        success: false,
        message: "Each item must have a valid product ID and positive integer quantity"
      });
      return;
    }

    if (productIds.has(item.product_id)) {
      res.status(400).json({
        success: false,
        message: "Duplicate products are not allowed in an order"
      });
      return;
    }

    productIds.add(item.product_id);
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
   await client.query("BEGIN");
   transactionStarted = true;

  const result = await client.query(
    `SELECT id, name, sku, price, stock, status
     FROM products
     WHERE id = ANY($1::uuid[])
     ORDER BY id
     FOR UPDATE`,
    [Array.from(productIds)]
  );

  const products = result.rows;

  if (products.length !== productIds.size) {
    res.status(400).json({
      success: false,
      message: "One or more products do not exist"
    });
    return;
  }

  const productMap = new Map(
  products.map((product) => [product.id, product])
);

for (const item of items) {
  const product = productMap.get(item.product_id);

  if (!product || product.status !== "active") {
    res.status(400).json({
      success: false,
      message: "One or more products are unavailable"
    });
    return;
  }

  if (item.quantity > product.stock) {
    res.status(400).json({
      success: false,
      message: `Insufficient stock for ${product.name}`,
      available: product.stock,
      requested: item.quantity
    });
    return;
  }
}

let subtotal = new Decimal(0);

const orderItems = items.map((item: {
  product_id: string;
  quantity: number;
}) => {
  const product = productMap.get(item.product_id)!;

  const unitPrice = new Decimal(product.price);

  const lineTotal = unitPrice.mul(item.quantity);

  subtotal = subtotal.plus(lineTotal);

  return {
    product_id: product.id,
    product_name: product.name,
    product_sku: product.sku,
    quantity: item.quantity,
    unit_price: unitPrice.toFixed(2),
    line_total: lineTotal.toFixed(2)
  };
});

const shippingFee = new Decimal(0)
const totalAmount = subtotal.plus(shippingFee);

const orderResult = await client.query(
  `INSERT INTO orders (
    customer_name,
    customer_phone,
    delivery_address,
    subtotal,
    shipping_fee,
    total_amount
  )
  VALUES ($1, $2, $3, $4, $5, $6)
  RETURNING *`,
  [
    customer_name.trim(),
    customer_phone.trim(),
    delivery_address.trim(),
    subtotal.toFixed(2),
    shippingFee.toFixed(2),
    totalAmount.toFixed(2)
  ]
);

const order = orderResult.rows[0];

for (const item of orderItems) {
  await client.query(
    `INSERT INTO order_items (
      order_id,
      product_id,
      product_name,
      product_sku,
      quantity,
      unit_price
    )
    VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      order.id,
      item.product_id,
      item.product_name,
      item.product_sku,
      item.quantity,
      item.unit_price
    ]
  );
}

const itemsResult = await client.query(
  `SELECT *
   FROM order_items
   WHERE order_id = $1
   ORDER BY created_at ASC`,
  [order.id]
);

await client.query("COMMIT");
transactionStarted = false;

res.status(201).json({
  success: true,
  message: "Order created successfully",
  data: {
    ...order,
    items: itemsResult.rows
  }
});

} catch (error) {
  console.error("Order creation failed:", error);

  res.status(500).json({
    success: false,
    message: "Unable to create order"
  });

} finally {
  let releaseError: Error | undefined;

  if (transactionStarted) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Transaction rollback failed:", rollbackError);

      releaseError = rollbackError instanceof Error
        ? rollbackError
        : new Error("Transaction rollback failed");
    }
  }

  client.release(releaseError);
}
});

export default router;