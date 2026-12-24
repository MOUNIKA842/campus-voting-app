import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import authRoutes from "./routes/auth.routes.js";
import voteRoutes from "./routes/vote.routes.js";

dotenv.config();

const app = express();
const uploadsDir = path.resolve(process.cwd(), "uploads");
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (health checks, curl, Postman) and configured frontends
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
  })
);
app.use(express.json());

// Serve uploaded candidate images statically
app.use("/uploads", express.static(uploadsDir));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api", voteRoutes);

// Catch multer / upload / CORS errors cleanly instead of returning HTML
app.use((err, _req, res, next) => {
  if (err) {
    return res.status(400).json({ error: err.message || "Request error." });
  }
  next();
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  console.log(`Serving uploads from: ${uploadsDir}`);
  console.log(`CORS allowed origins: ${allowedOrigins.join(", ")}`);
});