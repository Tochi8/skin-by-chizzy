import express from 'express';
import productRoutes from "./routes/product.routes.js";
import orderRoutes from "./routes/order.route.js";

const app = express();
const PORT = 3000;

app.use(express.json());

app.use("/api/products", productRoutes);

app.use("/api/orders", orderRoutes);

app.get("/", (req, res) => {
    res.send("Skin By Chizzy API is running");
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});