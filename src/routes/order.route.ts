import { Router } from "express";
import pool from "../database/pool.js";
import Decimal from "decimal.js";
import { z } from "zod";

const router = Router();

const createOrderSchema = z.object({
  customer_name: z.string().trim().min(1, "Customer name is required"),

  customer_phone: z.string().trim().min(1, "Customer phone is required"),

  delivery_address: z.string().trim().min(1, "Delivery address is required"),

  items: z.array(
    z.object({
      product_id: z.string().uuid('invalid product ID'),

      quantity: z.number()
      .int("Quantity must be an integer")
      .positive("Quantity must be greater than zero")
    }).strict()
  ).min(1, "At least one product is required")
}).strict().superRefine((data, ctx) => {
  const seen = new Set<string>();

  data.items.forEach((item, index) => {
    if(seen.has(item.product_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["items", index, "product_id"],
        message: "Duplicate products are not allowed in an order"
      });
    }
    
    seen.add(item.product_id);
  });
});

router.post("/", async (req, res) => {
  const validation = createOrderSchema.safeParse(req.body);

  if(!validation.success) {
    return res.status(400).json({
    success: false,
    message: "Invalid order data",
    errors: validation.error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message
    }))
    });
  }

  const {
    customer_name,
    customer_phone,
    delivery_address,
    items
  } = validation.data;

  const productIds = items.map((item) => item.product_id);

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

  if (products.length !== productIds.length) {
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