import { z } from "zod";

export const createOrderSchema = z.object({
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
