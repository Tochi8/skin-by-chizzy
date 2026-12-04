import { Router } from 'express';
import pool from "../database/pool.js";

const router = Router();

router.get("/", async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT
        id,
        name,
        description,
        price,
        stock,
        image_url,
        sku
      FROM products
      WHERE status = 'active'
      ORDER BY created_at DESC
    `);

    res.status(200).json({
      success: true,
      data: result.rows
    });

  } catch (error) {
    console.error("Failed to retrieve products:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve products"
    });
  }
});

router.post("/:id/restock", async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity, reason } = req.body ?? {};

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });
      return;
    }

    if (
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      res.status(400).json({
        success: false,
        message: "Quantity must be a positive integer"
      });
      return;
    }

    if (
      typeof reason !== "string" ||
      reason.trim() === ""
    ) {
      res.status(400).json({
        success: false,
        message: "A reason for restocking is required"
      });
      return;
    }

    const product = await pool.query(
      "SELECT id FROM products WHERE id = $1",
      [id]
    );

    if (product.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });
      return;
    }

    const result = await pool.query(
      `SELECT *
       FROM record_inventory_operation(
         $1,
         'restock',
         $2,
         $3,
         NULL,
         NULL
       )`,
      [id, quantity, reason.trim()]
    );

    res.status(201).json({
      success: true,
      message: "Product restocked successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Failed to restock product:", error);

    res.status(500).json({
      success: false,
      message: "Unable to restock product"
    });
  }
});

router.get("/:id/inventory", async (req, res) => {
  try {
    const { id } = req.params;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  if(!isUuid) {
    res.status(400).json({
      success: false,
      message: "Invalid product ID"
    });
  }

  const product = await pool.query(
      "SELECT id FROM products WHERE id = $1",
      [id]
    );

    if (product.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });
      return;
    }

  const result = await pool.query(
    `SELECT
         id,
         operation_type,
         stock_before,
         quantity_change,
         stock_after,
         reason,
         order_id,
         created_at
      FROM inventory_operations
      WHERE product_id = $1
      ORDER BY created_at DESC`,
      [id]
  );

  res.status(200).json({
    success: true,
    data: result.rows
  });

  } catch (error) {
    console.error("Failed to retrieve inventory history:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve inventory history"
    });
  }
});

router.get("/:id", async (req, res) => {
try {
    const { id } = req.params;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
      success: false,
      message: "Invalid product ID"
    });
    return;
  }

    const result = await pool.query(
       `SELECT
        id,
        name,
        description,
        price,
        stock,
        image_url,
        sku
      FROM products
      WHERE id = $1
      AND status = 'active'`,
      [id]
    );

    if(result.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Failed to retrieve product:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve product"
    });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      name,
      description,
      price,
      stock,
      image_url,
      sku
    } = req.body ?? {};

    if (
      typeof name !== "string" ||
      name.trim() === "" ||
      typeof sku !== "string" ||
      sku.trim() === "" ||
      typeof price !== "number" ||
      price <= 0 ||
      !Number.isFinite(price) ||
      (stock !== undefined &&
        (!Number.isInteger(stock) || stock < 0))
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid product data"
      });

      return;
    }

  const result = await pool.query(
     `INSERT INTO products (
        name,
        description,
        price,
        stock,
        image_url,
        sku
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING
        id,
        name,
        description,
        price,
        stock,
        image_url,
        sku,
        status,
        created_at`,
      [
        name.trim(),
        description ?? null,
        price,
        stock ?? 0,
        image_url ?? null,
        sku.trim()
      ]
    );

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: result.rows[0]
    });

  } catch (error) {
     console.error("Failed to create product:", error);
     
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      res.status(409).json({
        success: false,
        message: "A product with this SKU already exists"
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Unable to create product"
    });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body ?? {};

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });

      return;
    }

   const allowedFields = [
      "name",
      "description",
      "price",
      "image_url",
      "sku"
    ];

    const requestedFields = Object.keys(body);

   if (requestedFields.length === 0) {
      res.status(400).json({
        success: false,
        message: "No fields provided for update"
      });

      return;
    }

  const invalidFields = requestedFields.filter(
      field => !allowedFields.includes(field)
    );

    if (invalidFields.length > 0) {
      res.status(400).json({
        success: false,
        message: "Invalid fields provided",
        invalidFields
      });

      return;
    }

   if (
      "name" in body &&
      (typeof body.name !== "string" || body.name.trim() === "")
    ) {
      res.status(400).json({
        success: false,
        message: "Name must be a non-empty string"
      });

      return;
    }

    if (
      "description" in body &&
      body.description !== null &&
      typeof body.description !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "Description must be a string or null"
      });

      return;
    }

    if (
      "price" in body &&
      (
        typeof body.price !== "number" ||
        !Number.isFinite(body.price) ||
        body.price <= 0
      )
    ) {
      res.status(400).json({
        success: false,
        message: "Price must be a positive number"
      });

      return;
    }

    if (
      "image_url" in body &&
      body.image_url !== null &&
      typeof body.image_url !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "Image URL must be a string or null"
      });

      return;
    }

    if (
      "sku" in body &&
      (typeof body.sku !== "string" || body.sku.trim() === "")
    ) {
      res.status(400).json({
        success: false,
        message: "SKU must be a non-empty string"
      });

      return;
    }

  const fields: string[] = [];
  const values: unknown[] = [];

    for (const field of requestedFields) {
      let value = body[field];

      if (field === "name" || field === "sku") {
        value = value.trim();
      }

      values.push(value);

      fields.push(`${field} = $${values.length}`);
    }
  
  values.push(id);

  const result = await pool.query(
      `UPDATE products
       SET ${fields.join(", ")}
       WHERE id = $${values.length}
       RETURNING
         id,
         name,
         description,
         price,
         stock,
         image_url,
         sku,
         status,
         updated_at`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      data: result.rows[0]
    });
  
  } catch (error) {
    console.error("Failed to update product:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      res.status(409).json({
        success: false,
        message: "A product with this SKU already exists"
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Unable to update product"
    });
  }
});

router.post("/:id/adjustment", async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity, reason } = req.body ?? {};

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });
      return;
    }

    if (
      !Number.isInteger(quantity) ||
      quantity === 0
    ) {
      res.status(400).json({
        success: false,
        message: "Quantity must be a non-zero integer"
      });
      return;
    }

    if (
      typeof reason !== "string" ||
      reason.trim() === ""
    ) {
      res.status(400).json({
        success: false,
        message: "A reason for adjustment is required"
      });
      return;
    }

    const product = await pool.query(
      `SELECT id FROM products WHERE id = $1`,
      [id]
    );

    if (product.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });
      return;
    }

    const result = await pool.query(
       `SELECT *
       FROM record_inventory_operation(
         $1,
         'adjustment',
         $2,
         $3,
         NULL,
         NULL
       )`,
      [id, quantity, reason.trim()]
    );

    res.status(201).json({
      success: true,
      message: "Inventory adjusted successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Failed to adjust inventory:", error);

    if (
      error instanceof Error &&
      error.message.includes("Insufficient stock")
    ) {
      res.status(400).json({
        success: false,
        message: error.message
      });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Unable to adjust inventory"
    });
  }
  });

  router.delete("/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });
      return;
    }

    const result = await pool.query(
      `UPDATE products
       SET status = 'archived'
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Product not found"
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: result.rows[0]
    });

    } catch (error) {
      console.error("Failed to archive product:", error);

      res.status(500).json({
        success: false,
        message: "Unable to archive product"
      });
    }
  });

router.patch("/:id/restore", async (req, res) => {
  try {
    const { id } = req.params;

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });
      return;
    }

    const result = await pool.query(
      `UPDATE products
       SET status = 'active'
       WHERE id = $1
       AND status = 'archived'
       RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      const product = await pool.query(
        "SELECT status FROM products WHERE id = $1",
        [id]
      );

      if (product.rows.length === 0) {
        res.status(404).json({
          success: false,
          message: "Product not found"
        });
        return;
      }

      res.status(409).json({
        success: false,
        message: "Product is not archived"
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Product restored successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Failed to restore product:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23514"
    ) {
      res.status(400).json({
        success: false,
        message: "Product cannot be restored. A description and image URL are required."
      });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Unable to restore product"
    });
  }
});

router.patch("/:id/publish", async (req, res) => {
  try {
    const { id } = req.params;

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    if (!isUuid) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID"
      });
      return;
    }

    const result = await pool.query(
      `UPDATE products
       SET status = 'active'
       WHERE id = $1
       AND status = 'draft'
       RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      const product = await pool.query(
        "SELECT status FROM products WHERE id = $1",
        [id]
      );

      if (product.rows.length === 0) {
        res.status(404).json({
          success: false,
          message: "Product not found"
        });
        return;
      }

      res.status(409).json({
        success: false,
        message: "Only draft products can be published"
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Product published successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Failed to publish product:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23514"
    ) {
      res.status(400).json({
        success: false,
        message: "Product cannot be published. A description and image URL are required."
      });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Unable to publish product"
    });
  }
});

export default router;